using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using BoraFrango.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace BoraFrango.Api;

public static class CatalogEndpoints
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly HashSet<string> Muscles =
        ["chest", "upper-back", "lower-back", "shoulders", "biceps", "triceps", "forearms",
         "core", "quadriceps", "hamstrings", "adductors", "glutes", "calves"];

    public sealed record CatalogContent(CatalogData Catalog, List<ExerciseData> Exercises, List<GroupData> Groups);
    public sealed record CatalogData(string Id, string Name, List<string> GymNames, List<string> ExerciseIds,
        List<string>? OptionalExerciseIds);
    public sealed record GroupData(string Id, string Name, List<string> Regions, string CreatedAt, bool? Custom);
    public sealed record ExerciseData(
        string Id, string Name, List<string>? TrainingGroupIds, List<string>? TargetRegions,
        List<string> MuscleGroups, string Movement, string? Equipment, string? EquipmentCategory,
        string? ImageDataUrl, bool? Custom);

    public static void MapCatalogShares(this WebApplication app)
    {
        var shares = app.MapGroup("/api/catalog-shares").WithTags("Catalog shares");
        shares.MapGet("/", async (BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var records = await (from share in db.CatalogShares.AsNoTracking()
                                 join user in db.Users.AsNoTracking() on share.OwnerId equals user.Id
                                 where share.Active
                                 orderby share.Id
                                 select new { share.Id, share.OwnerId, OwnerName = user.Name, share.Json }).Take(100).ToListAsync(ct);
            return Results.Ok(records.Select(record =>
            {
                var content = JsonSerializer.Deserialize<CatalogContent>(record.Json, JsonOptions)!;
                return new
                {
                    record.Id, record.OwnerId, record.OwnerName,
                    content.Catalog.Name, content.Catalog.GymNames,
                    ExerciseCount = content.Exercises.Count
                };
            }));
        });

        shares.MapGet("/subscriptions", async (ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var userId = Auth.UserId(principal);
            var records = await (from subscription in db.CatalogSubscriptions.AsNoTracking()
                                 join share in db.CatalogShares.AsNoTracking() on subscription.ShareId equals share.Id
                                 join user in db.Users.AsNoTracking() on share.OwnerId equals user.Id
                                 where subscription.UserId == userId
                                 select new { share.Id, share.Active, share.OwnerId, OwnerName = user.Name, share.Json }).ToListAsync(ct);
            return Results.Ok(records.Select(record => new
            {
                record.Id, record.Active, record.OwnerId, record.OwnerName,
                Content = record.Active ? JsonSerializer.Deserialize<CatalogContent>(record.Json, JsonOptions) : null
            }));
        });

        shares.MapGet("/{id:guid}", async (
            Guid id, ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var key = id.ToString();
            var userId = Auth.UserId(principal);
            var share = await db.CatalogShares.AsNoTracking().SingleOrDefaultAsync(item => item.Id == key, ct);
            if (share is null || (!share.Active && share.OwnerId != userId))
                return Results.NotFound();
            var owner = await db.Users.AsNoTracking().Where(user => user.Id == share.OwnerId)
                .Select(user => user.Name).SingleAsync(ct);
            return Results.Ok(new
            {
                share.Id, share.Active, share.OwnerId, OwnerName = owner,
                Content = JsonSerializer.Deserialize<CatalogContent>(share.Json, JsonOptions)
            });
        });

        shares.MapPost("/", async (
            CatalogContent content, ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var validation = Validate(content);
            if (validation is not null) return Results.BadRequest(new { error = validation });
            var ownerId = Auth.UserId(principal);
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            var existing = await db.CatalogShares.AsNoTracking().SingleOrDefaultAsync(item => item.OwnerId == ownerId &&
                item.SourceId == content.Catalog.Id && item.Active, ct);
            if (existing is not null) return Results.Ok(new { existing.Id });
            if (!await MatchesSynchronizedContent(db, ownerId, content, false, ct))
                return Results.Conflict(new { error = "Sincronize o catálogo antes de publicá-lo." });
            var share = new CatalogShare
            {
                Id = Guid.NewGuid().ToString(), OwnerId = ownerId, SourceId = content.Catalog.Id,
                Json = JsonSerializer.Serialize(content, JsonOptions), Active = true, UpdatedAt = DateTimeOffset.UtcNow
            };
            db.CatalogShares.Add(share);
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
            return Results.Ok(new { share.Id });
        });

        shares.MapPut("/{id:guid}", async (
            Guid id, CatalogContent content, ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var validation = Validate(content);
            if (validation is not null) return Results.BadRequest(new { error = validation });
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            var share = await db.CatalogShares.FindAsync([id.ToString()], ct);
            if (share is null || share.OwnerId != Auth.UserId(principal)) return Results.NotFound();
            if (!share.Active) return Results.Conflict(new { error = "Este catálogo não está mais publicado." });
            if (share.SourceId != content.Catalog.Id) return Results.BadRequest(new { error = "Catálogo incompatível." });
            if (!await MatchesSynchronizedContent(db, share.OwnerId, content, true, ct))
                return Results.Conflict(new { error = "Sincronize o catálogo antes de atualizá-lo para seguidores." });
            var json = JsonSerializer.Serialize(content, JsonOptions);
            if (share.Json != json)
            {
                share.Json = json;
                share.UpdatedAt = DateTimeOffset.UtcNow;
                await db.SaveChangesAsync(ct);
            }
            await transaction.CommitAsync(ct);
            return Results.NoContent();
        });

        shares.MapDelete("/{id:guid}", async (
            Guid id, ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            var share = await db.CatalogShares.FindAsync([id.ToString()], ct);
            if (share is null || share.OwnerId != Auth.UserId(principal)) return Results.NotFound();
            var records = await (from record in db.SyncRecords
                                 join subscription in db.CatalogSubscriptions on record.UserId equals subscription.UserId
                                 where subscription.ShareId == share.Id && record.Kind == "workout" && !record.Deleted
                                 select record).ToListAsync(ct);
            foreach (var record in records)
            {
                using var workout = JsonDocument.Parse(record.Json);
                if (!workout.RootElement.TryGetProperty("catalogId", out var catalogId) ||
                    catalogId.ValueKind != JsonValueKind.String || catalogId.GetString() != $"followed-{share.Id}")
                    continue;
                record.Deleted = true;
                record.Json = "{\"reason\":\"unpublished-catalog\"}";
                record.UpdatedAt = DateTimeOffset.UtcNow;
            }
            share.Active = false;
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
            return Results.NoContent();
        });

        shares.MapPost("/{id:guid}/follow", async (
            Guid id, ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var key = id.ToString();
            var userId = Auth.UserId(principal);
            var share = await db.CatalogShares.AsNoTracking().SingleOrDefaultAsync(item => item.Id == key && item.Active, ct);
            if (share is null) return Results.NotFound();
            if (share.OwnerId == userId) return Results.BadRequest(new { error = "Este catálogo é seu." });
            if (!await db.CatalogSubscriptions.AnyAsync(item => item.UserId == userId && item.ShareId == key, ct))
            {
                db.CatalogSubscriptions.Add(new CatalogSubscription { UserId = userId, ShareId = key });
                await db.SaveChangesAsync(ct);
            }
            return Results.NoContent();
        });

        shares.MapDelete("/{id:guid}/follow", async (
            Guid id, ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var subscription = await db.CatalogSubscriptions.FindAsync([Auth.UserId(principal), id.ToString()], ct);
            if (subscription is not null)
            {
                if (await db.CatalogShares.AnyAsync(share => share.Id == subscription.ShareId && !share.Active, ct))
                    return Results.NoContent();
                db.CatalogSubscriptions.Remove(subscription);
                await db.SaveChangesAsync(ct);
            }
            return Results.NoContent();
        });
    }

    private static bool ValidText(string? value, int max) =>
        !string.IsNullOrWhiteSpace(value) && value.Length <= max;

    private static bool SameContent<T>(T? left, T right) =>
        left is not null && JsonNode.DeepEquals(
            JsonSerializer.SerializeToNode(left, JsonOptions), JsonSerializer.SerializeToNode(right, JsonOptions));

    private static async Task<bool> MatchesSynchronizedContent(
        BoraFrangoDbContext db, long ownerId, CatalogContent content, bool requireCatalog, CancellationToken ct)
    {
        var exerciseIds = content.Exercises.Select(item => item.Id).ToArray();
        var groupIds = content.Groups.Select(item => item.Id).ToArray();
        var records = await db.SyncRecords.AsNoTracking().Where(item => item.UserId == ownerId &&
            ((item.Kind == "catalog" && item.EntityId == content.Catalog.Id) ||
             (item.Kind == "exercise" && exerciseIds.Contains(item.EntityId)) ||
             (item.Kind == "training-group" && groupIds.Contains(item.EntityId)))).ToListAsync(ct);
        var catalog = records.FirstOrDefault(item => item.Kind == "catalog");
        if (catalog is null ? requireCatalog : catalog.Deleted ||
            !SameContent(JsonSerializer.Deserialize<CatalogData>(catalog.Json, JsonOptions), content.Catalog))
            return false;
        foreach (var record in records.Where(item => item.Kind == "exercise"))
            if (record.Deleted || !SameContent(JsonSerializer.Deserialize<ExerciseData>(record.Json, JsonOptions),
                    content.Exercises.First(item => item.Id == record.EntityId)))
                return false;
        foreach (var record in records.Where(item => item.Kind == "training-group"))
            if (record.Deleted || !SameContent(JsonSerializer.Deserialize<GroupData>(record.Json, JsonOptions),
                    content.Groups.First(item => item.Id == record.EntityId)))
                return false;
        return true;
    }

    private static string? Validate(CatalogContent? content)
    {
        if (content?.Catalog is not { } catalog || content.Exercises is null || content.Groups is null ||
            !ValidText(catalog.Id, 200) || !ValidText(catalog.Name, 150) ||
            catalog.GymNames is null || catalog.GymNames.Count > 50 ||
            catalog.GymNames.Any(name => !ValidText(name, 150)) ||
            catalog.ExerciseIds is null || content.Exercises.Count > 500 ||
            content.Groups.Count > 100)
            return "Confira o nome, as academias e os exercícios do catálogo.";
        if (catalog.ExerciseIds.Count != content.Exercises.Count ||
            catalog.ExerciseIds.Distinct(StringComparer.Ordinal).Count() != catalog.ExerciseIds.Count ||
            content.Exercises.Any(item => item is null || !ValidText(item.Id, 200)) ||
            content.Exercises.Select(item => item.Id).Distinct(StringComparer.Ordinal).Count() != content.Exercises.Count ||
            !catalog.ExerciseIds.ToHashSet(StringComparer.Ordinal).SetEquals(content.Exercises.Select(item => item.Id)))
            return "Os exercícios do catálogo são inválidos.";
        if (catalog.OptionalExerciseIds is { } optional &&
            (optional.Distinct(StringComparer.Ordinal).Count() != optional.Count ||
             optional.Any(id => !catalog.ExerciseIds.Contains(id, StringComparer.Ordinal))))
            return "Os exercícios opcionais do catálogo são inválidos.";
        if (content.Groups.Any(group => group is null || !ValidText(group.Id, 200) ||
            !ValidText(group.Name, 150) || !ValidText(group.CreatedAt, 100) || group.Regions is null ||
            group.Regions.Count > 100 || group.Regions.Any(region => !ValidText(region, 150))) ||
            content.Groups.Select(group => group.Id).Distinct(StringComparer.Ordinal).Count() != content.Groups.Count)
            return "Os grupos do catálogo são inválidos.";
        var groups = content.Groups.ToDictionary(group => group.Id, StringComparer.Ordinal);
        foreach (var exercise in content.Exercises)
        {
            if (!ValidText(exercise.Name, 150) || exercise.MuscleGroups is null ||
                exercise.MuscleGroups.Count > 13 || exercise.MuscleGroups.Any(muscle => !Muscles.Contains(muscle)) ||
                exercise.Movement is not ("push" or "pull" or "legs" or "core" or "unclassified") ||
                (exercise.MuscleGroups.Count == 0) != (exercise.Movement == "unclassified") ||
                exercise.Equipment?.Length > 150 ||
                exercise.EquipmentCategory is not (null or "machine" or "free" or "bodyweight") ||
                exercise.TrainingGroupIds?.Count > 20 || exercise.TargetRegions?.Count > 100 ||
                exercise.TrainingGroupIds?.Any(id => id is null || !groups.ContainsKey(id)) == true ||
                exercise.TargetRegions?.Any(region => !ValidText(region, 150)) == true ||
                !ValidImage(exercise.ImageDataUrl))
                return $"Confira os dados do exercício {exercise.Name}.";
        }
        return null;
    }

    private static bool ValidImage(string? image)
    {
        if (image is null) return true;
        var prefix = image.StartsWith("data:image/jpeg;base64,", StringComparison.Ordinal) ? "data:image/jpeg;base64," :
            image.StartsWith("data:image/png;base64,", StringComparison.Ordinal) ? "data:image/png;base64," :
            image.StartsWith("data:image/webp;base64,", StringComparison.Ordinal) ? "data:image/webp;base64," :
            image.StartsWith("data:image/gif;base64,", StringComparison.Ordinal) ? "data:image/gif;base64," : null;
        if (prefix is null || image.Length > 1_398_126 + prefix.Length) return false;
        var buffer = new byte[(image.Length - prefix.Length) * 3 / 4 + 3];
        if (!Convert.TryFromBase64Chars(image.AsSpan(prefix.Length), buffer, out var length) || length > 1024 * 1024)
            return false;
        return prefix.Contains("gif") ? length >= 6 && (buffer.AsSpan(0, 6).SequenceEqual("GIF87a"u8) || buffer.AsSpan(0, 6).SequenceEqual("GIF89a"u8)) :
            prefix.Contains("jpeg") ? length >= 3 && buffer[0] == 0xff && buffer[1] == 0xd8 && buffer[2] == 0xff :
            prefix.Contains("png") ? length >= 8 && buffer.AsSpan(0, 8).SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }) :
            length >= 12 && buffer.AsSpan(0, 4).SequenceEqual("RIFF"u8) && buffer.AsSpan(8, 4).SequenceEqual("WEBP"u8);
    }
}
