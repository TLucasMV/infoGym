using System.Security.Claims;
using System.Threading.RateLimiting;
using BoraFrango.Api;
using BoraFrango.Api.Data;
using BoraFrango.Api.Services;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.Google;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);
builder.Logging.AddFilter("System.Net.Http.HttpClient.ExerciseDb", LogLevel.Warning);

var connectionString = builder.Configuration.GetConnectionString("Default") ?? "Data Source=data/infogym.db";
var connection = new SqliteConnectionStringBuilder(connectionString);
connection.DataSource = Path.GetFullPath(Path.Combine(builder.Environment.ContentRootPath, connection.DataSource));
var dataDirectory = Path.GetDirectoryName(connection.DataSource)!;
Directory.CreateDirectory(dataDirectory);

builder.Services.AddDbContext<BoraFrangoDbContext>(options => options.UseSqlite(connection.ToString()));
builder.Services.AddSingleton(new PhotoStore(Path.Combine(dataDirectory, "photos")));
builder.Services.AddScoped<UserProvisioner>();
builder.Services.AddSingleton<ExerciseDbCooldown>();
builder.Services.AddHttpClient("ExerciseDb", client => client.Timeout = TimeSpan.FromSeconds(15))
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.OnRejected = (context, _) =>
    {
        context.HttpContext.Response.Headers.RetryAfter = "60";
        return ValueTask.CompletedTask;
    };
    options.AddFixedWindowLimiter("exercise-search", limiter =>
    {
        limiter.PermitLimit = 30;
        limiter.Window = TimeSpan.FromMinutes(1);
        limiter.QueueLimit = 0;
    });
    options.AddFixedWindowLimiter("exercise-media", limiter =>
    {
        limiter.PermitLimit = 120;
        limiter.Window = TimeSpan.FromMinutes(1);
        limiter.QueueLimit = 0;
    });
});

var keys = builder.Services.AddDataProtection()
    .SetApplicationName("InfoGym")
    .PersistKeysToFileSystem(new DirectoryInfo(Path.Combine(dataDirectory, "keys")));
if (OperatingSystem.IsWindows())
{
    keys.ProtectKeysWithDpapi(protectToLocalMachine: true);
}

var googleClientId = builder.Configuration["Authentication:Google:ClientId"];
var googleClientSecret = builder.Configuration["Authentication:Google:ClientSecret"];
var authOptions = new AuthOptions(
    !string.IsNullOrWhiteSpace(googleClientId) && !string.IsNullOrWhiteSpace(googleClientSecret),
    builder.Environment.IsDevelopment() && builder.Configuration.GetValue<bool>("Auth:DevLogin"));

var authentication = builder.Services
    .AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "infogym.session";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Lax;
        options.Cookie.SecurePolicy = builder.Environment.IsDevelopment()
            ? CookieSecurePolicy.SameAsRequest
            : CookieSecurePolicy.Always;
        options.ExpireTimeSpan = TimeSpan.FromDays(30);
        options.SlidingExpiration = true;
        options.Events.OnRedirectToLogin = context =>
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return Task.CompletedTask;
        };
    });

if (authOptions.GoogleEnabled)
{
    authentication.AddGoogle(options =>
    {
        options.ClientId = googleClientId!;
        options.ClientSecret = googleClientSecret!;
        options.CallbackPath = "/signin-google";
        options.Events.OnCreatingTicket = async context =>
        {
            var subject = context.User.GetProperty("sub").GetString()
                ?? throw new InvalidOperationException("Google did not provide a subject.");
            var picture = context.User.TryGetProperty("picture", out var value) ? value.GetString() : null;
            var users = context.HttpContext.RequestServices.GetRequiredService<UserProvisioner>();
            var user = await users.UpsertAsync(
                subject,
                context.Principal?.FindFirstValue(ClaimTypes.Email),
                context.Principal?.FindFirstValue(ClaimTypes.Name),
                picture,
                context.HttpContext.RequestAborted);
            context.Identity!.AddClaim(new Claim(Auth.UserIdClaim, user.Id.ToString()));
        };
    });
}

builder.Services.AddAuthorizationBuilder()
    .SetFallbackPolicy(new Microsoft.AspNetCore.Authorization.AuthorizationPolicyBuilder()
        .RequireAuthenticatedUser()
        .Build());

if (builder.Configuration.GetValue<bool>("Auth:TrustForwardedHeaders"))
{
    builder.Services.Configure<ForwardedHeadersOptions>(options =>
    {
        options.ForwardedHeaders = ForwardedHeaders.XForwardedProto | ForwardedHeaders.XForwardedHost;
        options.KnownIPNetworks.Clear();
        options.KnownProxies.Clear();
    });
}

var app = builder.Build();

if (!authOptions.GoogleEnabled)
{
    app.Logger.LogWarning("Google sign-in is disabled. Configure Authentication:Google:ClientId and ClientSecret.");
}

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<BoraFrangoDbContext>();
    await db.Database.EnsureCreatedAsync();
    await db.Database.ExecuteSqlRawAsync("""
        CREATE TABLE IF NOT EXISTS "SocialProfiles" (
            "UserId" INTEGER NOT NULL PRIMARY KEY,
            "IsPrivate" INTEGER NOT NULL,
            FOREIGN KEY ("UserId") REFERENCES "Users" ("Id") ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS "SocialFollows" (
            "FollowerId" INTEGER NOT NULL,
            "FollowedId" INTEGER NOT NULL,
            "Accepted" INTEGER NOT NULL,
            "CreatedAt" TEXT NOT NULL,
            PRIMARY KEY ("FollowerId", "FollowedId"),
            FOREIGN KEY ("FollowerId") REFERENCES "Users" ("Id") ON DELETE CASCADE,
            FOREIGN KEY ("FollowedId") REFERENCES "Users" ("Id") ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS "IX_SocialFollows_FollowedId" ON "SocialFollows" ("FollowedId");
        CREATE TABLE IF NOT EXISTS "CatalogShares" (
            "Id" TEXT NOT NULL PRIMARY KEY,
            "OwnerId" INTEGER NOT NULL,
            "SourceId" TEXT NOT NULL,
            "Json" TEXT NOT NULL,
            "Active" INTEGER NOT NULL,
            "UpdatedAt" TEXT NOT NULL,
            FOREIGN KEY ("OwnerId") REFERENCES "Users" ("Id") ON DELETE CASCADE
        );
        CREATE UNIQUE INDEX IF NOT EXISTS "IX_CatalogShares_OwnerId_SourceId"
            ON "CatalogShares" ("OwnerId", "SourceId") WHERE "Active" = 1;
        CREATE TABLE IF NOT EXISTS "CatalogSubscriptions" (
            "UserId" INTEGER NOT NULL,
            "ShareId" TEXT NOT NULL,
            PRIMARY KEY ("UserId", "ShareId"),
            FOREIGN KEY ("UserId") REFERENCES "Users" ("Id") ON DELETE CASCADE,
            FOREIGN KEY ("ShareId") REFERENCES "CatalogShares" ("Id") ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS "IX_CatalogSubscriptions_ShareId" ON "CatalogSubscriptions" ("ShareId");
        CREATE TABLE IF NOT EXISTS "WorkoutShares" (
            "Id" TEXT NOT NULL PRIMARY KEY,
            "OwnerId" INTEGER NOT NULL,
            "Json" TEXT NOT NULL,
            FOREIGN KEY ("OwnerId") REFERENCES "Users" ("Id") ON DELETE CASCADE
        );
        """);
}

app.UseForwardedHeaders();

app.Use(async (context, next) =>
{
    if (context.Request.Path.StartsWithSegments("/api/catalog-shares") &&
        (HttpMethods.IsPost(context.Request.Method) || HttpMethods.IsPut(context.Request.Method)))
    {
        var limit = context.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (limit is { IsReadOnly: false }) limit.MaxRequestBodySize = 8 * 1024 * 1024;
    }
    if (context.Request.Path.StartsWithSegments("/api/workout-shares") &&
        HttpMethods.IsPost(context.Request.Method))
    {
        var limit = context.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (limit is { IsReadOnly: false }) limit.MaxRequestBodySize = 1024 * 1024;
    }
    await next(context);
});

var servesWeb = app.Environment.WebRootFileProvider.GetFileInfo("index.html").Exists;
if (servesWeb)
{
    app.UseDefaultFiles();
    app.UseStaticFiles();
}

app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

app.MapGet("/api/health", () => Results.Ok(new { status = "ok" })).AllowAnonymous();
app.MapAuth(authOptions);
app.MapSync();
app.MapSocial();
app.MapCatalogShares();
app.MapWorkoutShares();
app.MapExerciseImages();

if (servesWeb)
{
    app.MapFallback("/api/{**path}", () => Results.NotFound()).AllowAnonymous();
    app.MapFallbackToFile("index.html").AllowAnonymous();
}

app.Run();
