using System.Security.Claims;
using System.Text.Json;
using InfoGym.Api.Data;
using InfoGym.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace InfoGym.Api;

public static class SyncEndpoints
{
    private static readonly string[] Kinds = ["gym", "exercise", "training-group", "workout", "image"];

    public static void MapSync(this WebApplication app)
    {
        var sync = app.MapGroup("/api/sync").WithTags("Sync");

        sync.MapGet("/", async (
            InfoGymDbContext db,
            ClaimsPrincipal principal,
            CancellationToken cancellationToken) =>
        {
            var userId = Auth.UserId(principal);
            var records = await db.SyncRecords.AsNoTracking()
                .Where(record => record.UserId == userId)
                .Select(record => new
                {
                    record.Kind,
                    EntityId = record.EntityId,
                    record.UpdatedAt,
                    record.Deleted,
                    Payload = JsonSerializer.Deserialize<JsonElement>(record.Json)
                })
                .ToListAsync(cancellationToken);
            return Results.Ok(records.OrderBy(record => record.UpdatedAt));
        });

        sync.MapPut("/{kind}/{entityId}", async (
            string kind,
            string entityId,
            HttpRequest request,
            InfoGymDbContext db,
            ClaimsPrincipal principal,
            CancellationToken cancellationToken) =>
        {
            if (!Kinds.Contains(kind, StringComparer.Ordinal) || entityId.Length is < 1 or > 200)
            {
                return Results.BadRequest(new { error = "Invalid sync item." });
            }

            using var document = await JsonDocument.ParseAsync(request.Body, cancellationToken: cancellationToken);
            if (document.RootElement.ValueKind != JsonValueKind.Object)
            {
                return Results.BadRequest(new { error = "The sync payload must be an object." });
            }

            var json = document.RootElement.GetRawText();
            var userId = Auth.UserId(principal);
            var record = await db.SyncRecords.FindAsync([userId, kind, entityId], cancellationToken);
            if (record is null)
            {
                db.SyncRecords.Add(new SyncRecord
                {
                    UserId = userId,
                    Kind = kind,
                    EntityId = entityId,
                    Json = json,
                    UpdatedAt = DateTimeOffset.UtcNow
                });
            }
            else
            {
                record.Json = json;
                record.UpdatedAt = DateTimeOffset.UtcNow;
                record.Deleted = false;
            }

            await db.SaveChangesAsync(cancellationToken);
            return Results.NoContent();
        });

        sync.MapDelete("/{kind}/{entityId}", async (
            string kind,
            string entityId,
            InfoGymDbContext db,
            PhotoStore photos,
            ClaimsPrincipal principal,
            CancellationToken cancellationToken) =>
        {
            if (!Kinds.Contains(kind, StringComparer.Ordinal))
            {
                return Results.BadRequest(new { error = "Invalid sync item." });
            }

            var userId = Auth.UserId(principal);
            var record = await db.SyncRecords.FindAsync([userId, kind, entityId], cancellationToken);
            if (record is null)
            {
                db.SyncRecords.Add(new SyncRecord
                {
                    UserId = userId,
                    Kind = kind,
                    EntityId = entityId,
                    Json = "{}",
                    UpdatedAt = DateTimeOffset.UtcNow,
                    Deleted = true
                });
            }
            else
            {
                record.Deleted = true;
                record.Json = "{}";
                record.UpdatedAt = DateTimeOffset.UtcNow;
            }

            if (kind == "image")
            {
                var image = await db.Images.SingleOrDefaultAsync(
                    item => item.UserId == userId && item.Id == entityId,
                    cancellationToken);
                if (image is not null)
                {
                    photos.Delete(userId, image.FileName);
                    db.Images.Remove(image);
                }
            }

            await db.SaveChangesAsync(cancellationToken);
            return Results.NoContent();
        });

        app.MapPut("/api/images/{id}", async (
            string id,
            HttpRequest request,
            InfoGymDbContext db,
            PhotoStore photos,
            ClaimsPrincipal principal,
            CancellationToken cancellationToken) =>
        {
            if (id.Length is < 1 or > 200)
            {
                return Results.BadRequest(new { error = "Invalid image ID." });
            }

            var userId = Auth.UserId(principal);
            var saved = await photos.SaveAsync(userId, request.Body, cancellationToken);
            if (saved.TooLarge)
            {
                return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            }
            if (saved.FileName is null || saved.MimeType is null)
            {
                return Results.BadRequest(new { error = "Only JPEG, PNG, and WebP images are supported." });
            }

            var image = await db.Images.SingleOrDefaultAsync(
                item => item.UserId == userId && item.Id == id,
                cancellationToken);
            if (image is null)
            {
                db.Images.Add(new StoredImage
                {
                    UserId = userId,
                    Id = id,
                    FileName = saved.FileName,
                    MimeType = saved.MimeType
                });
            }
            else
            {
                photos.Delete(userId, image.FileName);
                image.FileName = saved.FileName;
                image.MimeType = saved.MimeType;
            }

            await db.SaveChangesAsync(cancellationToken);
            return Results.NoContent();
        });

        app.MapGet("/api/images/{id}", async (
            string id,
            InfoGymDbContext db,
            PhotoStore photos,
            ClaimsPrincipal principal,
            CancellationToken cancellationToken) =>
        {
            var userId = Auth.UserId(principal);
            var image = await db.Images.AsNoTracking()
                .SingleOrDefaultAsync(item => item.UserId == userId && item.Id == id, cancellationToken);
            var path = image is null ? null : photos.GetPath(userId, image.FileName);
            return path is null
                ? Results.NotFound()
                : Results.File(path, image!.MimeType);
        });
    }
}
