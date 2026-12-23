using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using BoraFrango.Api.Data;
using BoraFrango.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace BoraFrango.Api;

public static class SyncEndpoints
{
    private static readonly string[] Kinds = ["gym", "exercise", "training-group", "workout", "image", "catalog"];

    public static void MapSync(this WebApplication app)
    {
        var sync = app.MapGroup("/api/sync").WithTags("Sync");

        sync.MapGet("/", async (
            BoraFrangoDbContext db,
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
            BoraFrangoDbContext db,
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

            var userId = Auth.UserId(principal);
            await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
            var record = await db.SyncRecords.FindAsync([userId, kind, entityId], cancellationToken);
            var payload = JsonNode.Parse(document.RootElement.GetRawText())!.AsObject();
            if (kind == "training-group" && request.Headers["X-InfoGym-Training-Group-Create"] == "1" &&
                record is not null &&
                (record.Deleted || !JsonNode.DeepEquals(JsonNode.Parse(record.Json), payload)))
                return Results.Conflict(new { error = "Training group changed on another device." });
            if (kind == "workout")
            {
                if (record is { Deleted: true } &&
                    (JsonNode.Parse(record.Json) as JsonObject)?["reason"]?.GetValue<string>() == "unpublished-catalog")
                    return Results.Conflict(new { error = "This workout belonged to an unpublished catalog." });
                if (payload["catalogId"] is JsonValue catalogId &&
                    catalogId.TryGetValue<string>(out var catalogKey) &&
                    catalogKey.StartsWith("followed-", StringComparison.Ordinal) &&
                    Guid.TryParse(catalogKey["followed-".Length..], out var shareId) &&
                    await db.CatalogShares.AnyAsync(share => share.Id == shareId.ToString() && !share.Active, cancellationToken))
                    return Results.Conflict(new { error = "This catalog is no longer published." });
            }
            if (kind == "exercise")
            {
                if (request.Headers["X-InfoGym-Exercise-Revision"] != "2" ||
                    payload["entity"] is not JsonObject entity || !payload.ContainsKey("previous") ||
                    StringValue(entity["id"]) != entityId ||
                    (payload["previous"] is not null && payload["previous"] is not JsonObject))
                    return Results.Conflict(new { error = "Update the application before synchronizing exercises." });
                var previous = payload["previous"] as JsonObject;
                if (previous is not null && StringValue(previous["id"]) != entityId)
                    return Results.BadRequest(new { error = "Invalid exercise revision." });
                var remote = record is { Deleted: false } ? JsonNode.Parse(record.Json) as JsonObject : null;
                if (remote is not null && !JsonNode.DeepEquals(remote, previous) && !JsonNode.DeepEquals(remote, entity))
                    return Results.Conflict(new { error = "Exercise changed on another device." });
                if (remote is null && record is not null && previous is not null)
                    return Results.Conflict(new { error = "Exercise was deleted on another device." });
                if (!await SnapshotWorkouts(db, userId, entityId, remote ?? previous, cancellationToken))
                    return Results.Conflict(new { error = "An older workout cannot be safely preserved." });
                payload = (JsonObject)entity.DeepClone();
            }
            else if (kind == "catalog")
            {
                if (request.Headers["X-InfoGym-Catalog-Revision"] != "2" ||
                    payload["entity"] is not JsonObject entity || !payload.ContainsKey("previous") ||
                    StringValue(entity["id"]) != entityId ||
                    (payload["previous"] is not null && payload["previous"] is not JsonObject))
                    return Results.Conflict(new { error = "Update the application before synchronizing catalogs." });
                var previous = payload["previous"] as JsonObject;
                if (previous is not null && StringValue(previous["id"]) != entityId)
                    return Results.BadRequest(new { error = "Invalid catalog revision." });
                var remote = record is { Deleted: false } ? JsonNode.Parse(record.Json) as JsonObject : null;
                if (remote is not null && !JsonNode.DeepEquals(remote, previous) && !JsonNode.DeepEquals(remote, entity))
                    return Results.Conflict(new { error = "Catalog changed on another device." });
                if (record is { Deleted: true })
                    return Results.Conflict(new { error = "Catalog was deleted on another device." });
                payload = (JsonObject)entity.DeepClone();
            }
            else if (kind == "workout" && !PreserveWorkoutSnapshots(payload, record))
            {
                return Results.Conflict(new { error = "Update the application to preserve workout history." });
            }

            var json = payload.ToJsonString();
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
            await transaction.CommitAsync(cancellationToken);
            return Results.NoContent();
        });

        sync.MapDelete("/{kind}/{entityId}", async (
            string kind,
            string entityId,
            BoraFrangoDbContext db,
            PhotoStore photos,
            ClaimsPrincipal principal,
            CancellationToken cancellationToken) =>
        {
            if (!Kinds.Contains(kind, StringComparer.Ordinal))
            {
                return Results.BadRequest(new { error = "Invalid sync item." });
            }
            if (kind == "catalog")
                return Results.Conflict(new { error = "Catalog deletion is not supported." });

            var userId = Auth.UserId(principal);
            await using var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
            var record = await db.SyncRecords.FindAsync([userId, kind, entityId], cancellationToken);
            if (kind == "exercise")
            {
                var previous = record is { Deleted: false } ? JsonNode.Parse(record.Json) as JsonObject : null;
                if (!await SnapshotWorkouts(db, userId, entityId, previous, cancellationToken))
                    return Results.Conflict(new { error = "An older workout cannot be safely preserved." });
            }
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
            await transaction.CommitAsync(cancellationToken);
            return Results.NoContent();
        });

        app.MapPut("/api/images/{id}", async (
            string id,
            HttpRequest request,
            BoraFrangoDbContext db,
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
            BoraFrangoDbContext db,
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

    private static async Task<bool> SnapshotWorkouts(
        BoraFrangoDbContext db, long userId, string exerciseId, JsonObject? previous, CancellationToken ct)
    {
        var workouts = await db.SyncRecords
            .Where(item => item.UserId == userId && item.Kind == "workout" && !item.Deleted)
            .ToListAsync(ct);
        foreach (var workout in workouts)
        {
            if (JsonNode.Parse(workout.Json) is not JsonObject root || root["exercises"] is not JsonArray entries)
                return false;
            var changed = false;
            foreach (var value in entries)
            {
                if (value is not JsonObject entry) return false;
                if (StringValue(entry["exerciseId"]) != exerciseId || entry["exerciseSnapshot"] is not null)
                    continue;
                if (previous is null) return false;
                entry["exerciseSnapshot"] = previous.DeepClone();
                changed = true;
            }
            if (changed)
            {
                workout.Json = root.ToJsonString();
                workout.UpdatedAt = DateTimeOffset.UtcNow;
            }
        }
        return true;
    }

    private static bool PreserveWorkoutSnapshots(JsonObject incoming, SyncRecord? record)
    {
        if (incoming["exercises"] is not JsonArray entries) return false;
        var previous = record is { Deleted: false } ? JsonNode.Parse(record.Json) as JsonObject : null;
        if (previous?["trainingGroupNames"] is JsonArray groupNames)
            incoming["trainingGroupNames"] = groupNames.DeepClone();
        var previousEntries = previous?["exercises"] as JsonArray;
        foreach (var value in entries)
        {
            if (value is not JsonObject entry) return false;
            var entryId = StringValue(entry["id"]);
            var exerciseId = StringValue(entry["exerciseId"]);
            if (string.IsNullOrEmpty(entryId) || string.IsNullOrEmpty(exerciseId)) return false;
            var existing = previousEntries?.OfType<JsonObject>().FirstOrDefault(candidate =>
                StringValue(candidate["id"]) == entryId && StringValue(candidate["exerciseId"]) == exerciseId);
            if (existing?["exerciseSnapshot"] is JsonObject snapshot)
                entry["exerciseSnapshot"] = snapshot.DeepClone();
            if (entry["exerciseSnapshot"] is not JsonObject current ||
                StringValue(current["id"]) != exerciseId) return false;
        }
        return true;
    }

    private static string? StringValue(JsonNode? node) =>
        node is JsonValue value && value.TryGetValue<string>(out var text) ? text : null;
}
