using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace BoraFrango.Api;

public sealed class ExerciseDbCooldown
{
    private readonly object gate = new();
    private DateTimeOffset retryAt;

    public int RemainingSeconds()
    {
        lock (gate) return Math.Max(0, (int)Math.Ceiling((retryAt - DateTimeOffset.UtcNow).TotalSeconds));
    }

    public void Observe(HttpResponseMessage response)
    {
        var now = DateTimeOffset.UtcNow;
        var retry = response.Headers.RetryAfter;
        var until = retry?.Date ?? now.Add(retry?.Delta ?? TimeSpan.FromMinutes(1));
        if (until <= now) until = now.AddSeconds(1);
        lock (gate)
        {
            if (until > retryAt) retryAt = until;
        }
    }
}

public static partial class ExerciseImageEndpoints
{
    private const int ImageLimit = 1024 * 1024;
    private static readonly Uri ApiBase = new("https://oss.exercisedb.dev/");
    private static readonly Uri MediaBase = new("https://static.exercisedb.dev/");
    private sealed record SearchRequest(string? Name);

    [GeneratedRegex("^[A-Za-z0-9]{1,32}$")]
    private static partial Regex ValidId();

    public static void MapExerciseImages(this WebApplication app)
    {
        app.MapPost("/api/exercise-images/search", Search).AllowAnonymous().RequireRateLimiting("exercise-search");
        app.MapGet("/api/exercise-images/{id}", Image).AllowAnonymous().RequireRateLimiting("exercise-media");
    }

    private static async Task<IResult> Search(SearchRequest request, IHttpClientFactory factory, HttpContext context, ILoggerFactory logs, ExerciseDbCooldown cooldown)
    {
        var name = request.Name?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length > 150)
            return Results.BadRequest(new { message = "Informe um nome de exercício de até 150 caracteres." });
        if (cooldown.RemainingSeconds() is > 0 and var wait)
            return RateLimited(context, wait);
        try
        {
            var client = factory.CreateClient("ExerciseDb");
            using var response = await client.GetAsync(new Uri(ApiBase,
                $"api/v1/exercises?name={Uri.EscapeDataString(name)}&limit=25"),
                HttpCompletionOption.ResponseHeadersRead, context.RequestAborted);
            if (response.StatusCode == HttpStatusCode.TooManyRequests)
            {
                cooldown.Observe(response);
                return RateLimited(context, cooldown.RemainingSeconds());
            }
            if (!response.IsSuccessStatusCode)
            {
                logs.CreateLogger("ExerciseDB").LogWarning("ExerciseDB search returned HTTP {Status}.", (int)response.StatusCode);
                return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
            }
            var bytes = await ReadLimited(response, 256 * 1024, context.RequestAborted);
            using var json = JsonDocument.Parse(bytes);
            var root = json.RootElement;
            if (root.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("success", out var success) || success.ValueKind != JsonValueKind.True ||
                !root.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Array)
                throw new InvalidDataException("Invalid ExerciseDB response.");
            var results = new List<object>();
            foreach (var item in data.EnumerateArray().Take(25))
            {
                if (item.ValueKind != JsonValueKind.Object ||
                    !item.TryGetProperty("exerciseId", out var idValue) || idValue.ValueKind != JsonValueKind.String ||
                    !item.TryGetProperty("name", out var nameValue) || nameValue.ValueKind != JsonValueKind.String ||
                    !item.TryGetProperty("gifUrl", out var gifValue) || gifValue.ValueKind != JsonValueKind.String)
                    throw new InvalidDataException("Invalid ExerciseDB exercise.");
                var id = idValue.GetString()!;
                var gif = gifValue.GetString();
                if (!ValidId().IsMatch(id) || gif != new Uri(MediaBase, $"media/{id}.gif").AbsoluteUri)
                    throw new InvalidDataException("Invalid ExerciseDB media URL.");
                results.Add(new { id, name = nameValue.GetString() });
            }
            context.Response.Headers.CacheControl = "no-store";
            return Results.Ok(results);
        }
        catch (Exception error) when (error is HttpRequestException or TaskCanceledException or JsonException or InvalidDataException or IOException)
        {
            if (context.RequestAborted.IsCancellationRequested) throw;
            logs.CreateLogger("ExerciseDB").LogWarning(error, "ExerciseDB search failed.");
            return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
        }
    }

    private static async Task<IResult> Image(string id, IHttpClientFactory factory, HttpContext context, ILoggerFactory logs, ExerciseDbCooldown cooldown)
    {
        if (!ValidId().IsMatch(id)) return Results.BadRequest();
        if (cooldown.RemainingSeconds() is > 0 and var wait)
            return RateLimited(context, wait);
        try
        {
            using var response = await factory.CreateClient("ExerciseDb").GetAsync(
                new Uri(MediaBase, $"media/{id}.gif"), HttpCompletionOption.ResponseHeadersRead, context.RequestAborted);
            if (response.StatusCode == HttpStatusCode.TooManyRequests)
            {
                cooldown.Observe(response);
                return RateLimited(context, cooldown.RemainingSeconds());
            }
            if (!response.IsSuccessStatusCode)
            {
                logs.CreateLogger("ExerciseDB").LogWarning("ExerciseDB media returned HTTP {Status}.", (int)response.StatusCode);
                return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
            }
            var bytes = await ReadLimited(response, ImageLimit, context.RequestAborted);
            if (bytes.Length < 6 || (!bytes.AsSpan(0, 6).SequenceEqual("GIF87a"u8) &&
                                     !bytes.AsSpan(0, 6).SequenceEqual("GIF89a"u8)))
                throw new InvalidDataException("Invalid GIF.");
            context.Response.Headers.CacheControl = "no-store";
            return Results.File(bytes, "image/gif");
        }
        catch (Exception error) when (error is HttpRequestException or TaskCanceledException or InvalidDataException or IOException)
        {
            if (context.RequestAborted.IsCancellationRequested) throw;
            logs.CreateLogger("ExerciseDB").LogWarning(error, "ExerciseDB media request failed.");
            return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
        }
    }

    private static IResult RateLimited(HttpContext context, int seconds)
    {
        context.Response.Headers.RetryAfter = Math.Max(1, seconds).ToString();
        return Results.StatusCode(StatusCodes.Status429TooManyRequests);
    }

    private static async Task<byte[]> ReadLimited(HttpResponseMessage response, int limit, CancellationToken token)
    {
        if (response.Content.Headers.ContentLength > limit) throw new InvalidDataException("Response exceeds size limit.");
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(token);
        deadline.CancelAfter(TimeSpan.FromSeconds(15));
        await using var stream = await response.Content.ReadAsStreamAsync(deadline.Token);
        using var buffer = new MemoryStream();
        var chunk = new byte[8192];
        int read;
        while ((read = await stream.ReadAsync(chunk, deadline.Token)) > 0)
        {
            if (buffer.Length + read > limit) throw new InvalidDataException("Response exceeds size limit.");
            buffer.Write(chunk, 0, read);
        }
        return buffer.ToArray();
    }
}
