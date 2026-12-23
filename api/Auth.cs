using System.Security.Claims;
using BoraFrango.Api.Data;
using BoraFrango.Api.Services;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.Google;
using Microsoft.EntityFrameworkCore;

namespace BoraFrango.Api;

public sealed record AuthOptions(bool GoogleEnabled, bool DevLoginEnabled);

public static class Auth
{
    public const string UserIdClaim = "infogym:user-id";

    public static void MapAuth(this WebApplication app, AuthOptions options)
    {
        var auth = app.MapGroup("/auth").WithTags("Auth").AllowAnonymous();

        auth.MapGet("/config", () => Results.Ok(new { googleEnabled = options.GoogleEnabled }));

        auth.MapGet("/login", (string? returnUrl) =>
            options.GoogleEnabled
                ? Results.Challenge(
                    new AuthenticationProperties { RedirectUri = SafeReturnUrl(returnUrl), IsPersistent = true },
                    [GoogleDefaults.AuthenticationScheme])
                : Results.StatusCode(StatusCodes.Status503ServiceUnavailable));

        if (options.DevLoginEnabled)
        {
            auth.MapGet("/dev-login", async (
                string email,
                string? name,
                string? returnUrl,
                HttpContext http,
                UserProvisioner users,
                CancellationToken cancellationToken) =>
            {
                var user = await users.UpsertAsync(
                    $"dev:{email.Trim().ToLowerInvariant()}",
                    email,
                    name ?? email,
                    null,
                    cancellationToken);
                var identity = new ClaimsIdentity(
                    [new Claim(UserIdClaim, user.Id.ToString()), new Claim(ClaimTypes.Name, user.Name)],
                    CookieAuthenticationDefaults.AuthenticationScheme);
                await http.SignInAsync(
                    CookieAuthenticationDefaults.AuthenticationScheme,
                    new ClaimsPrincipal(identity),
                    new AuthenticationProperties { IsPersistent = true });
                return Results.Redirect(SafeReturnUrl(returnUrl));
            });
        }

        auth.MapPost("/logout", async (HttpContext http) =>
        {
            await http.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Results.NoContent();
        });

        app.MapGet("/api/me", async (BoraFrangoDbContext db, ClaimsPrincipal principal, CancellationToken ct) =>
        {
            if (!long.TryParse(principal.FindFirstValue(UserIdClaim), out var userId))
            {
                return Results.Unauthorized();
            }

            var user = await db.Users.AsNoTracking()
                .Where(item => item.Id == userId)
                .Select(item => new { item.Id, item.Name, item.Email, item.PictureUrl })
                .SingleOrDefaultAsync(ct);
            return user is null ? Results.Unauthorized() : Results.Ok(user);
        });
    }

    public static long UserId(ClaimsPrincipal principal)
    {
        var value = principal.FindFirstValue(UserIdClaim);
        return long.TryParse(value, out var id)
            ? id
            : throw new InvalidOperationException("The authenticated user claim is missing.");
    }

    public static string SafeReturnUrl(string? url) =>
        !string.IsNullOrEmpty(url) && url[0] == '/' && !url.StartsWith("//") && !url.StartsWith("/\\")
            ? url
            : "/";
}
