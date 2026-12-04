using System.Security.Claims;
using InfoGym.Api;
using InfoGym.Api.Data;
using InfoGym.Api.Services;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.Google;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

var connectionString = builder.Configuration.GetConnectionString("Default") ?? "Data Source=data/infogym.db";
var connection = new SqliteConnectionStringBuilder(connectionString);
connection.DataSource = Path.GetFullPath(Path.Combine(builder.Environment.ContentRootPath, connection.DataSource));
var dataDirectory = Path.GetDirectoryName(connection.DataSource)!;
Directory.CreateDirectory(dataDirectory);

builder.Services.AddDbContext<InfoGymDbContext>(options => options.UseSqlite(connection.ToString()));
builder.Services.AddSingleton(new PhotoStore(Path.Combine(dataDirectory, "photos")));
builder.Services.AddScoped<UserProvisioner>();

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
    await scope.ServiceProvider.GetRequiredService<InfoGymDbContext>().Database.EnsureCreatedAsync();
}

app.UseForwardedHeaders();

var servesWeb = app.Environment.WebRootFileProvider.GetFileInfo("index.html").Exists;
if (servesWeb)
{
    app.UseDefaultFiles();
    app.UseStaticFiles();
}

app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/api/health", () => Results.Ok(new { status = "ok" })).AllowAnonymous();
app.MapAuth(authOptions);
app.MapSync();

if (servesWeb)
{
    app.MapFallback("/api/{**path}", () => Results.NotFound()).AllowAnonymous();
    app.MapFallbackToFile("index.html").AllowAnonymous();
}

app.Run();
