using System.Security.Claims;
using System.Text.Json;
using BoraFrango.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace BoraFrango.Api;

public static class SocialEndpoints
{
    public sealed record PrivacyRequest(bool IsPrivate);

    public static void MapSocial(this WebApplication app)
    {
        var social = app.MapGroup("/api/social").WithTags("Social");

        social.MapGet("/profiles/{id:long}", async (
            long id, ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var user = await db.Users.AsNoTracking()
                .Where(item => item.Id == id)
                .Select(item => new { item.Id, item.Name })
                .SingleOrDefaultAsync(ct);
            if (user is null) return Results.NotFound();

            var isPrivate = await db.SocialProfiles.AsNoTracking()
                .Where(profile => profile.UserId == id)
                .Select(profile => profile.IsPrivate)
                .SingleOrDefaultAsync(ct);
            string? relationship = null;
            if (long.TryParse(principal.FindFirstValue(Auth.UserIdClaim), out var viewerId))
            {
                if (viewerId == id) relationship = "self";
                else
                {
                    var follow = await db.SocialFollows.AsNoTracking()
                        .SingleOrDefaultAsync(item => item.FollowerId == viewerId && item.FollowedId == id, ct);
                    if (follow is not null) relationship = follow.Accepted ? "following" : "pending";
                }
            }
            return Results.Ok(new { user.Id, user.Name, IsPrivate = isPrivate, Relationship = relationship });
        }).AllowAnonymous();

        social.MapGet("/people", async (
            string? q, ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var userId = Auth.UserId(principal);
            var search = (q ?? "").Trim();
            if (search.Length > 100) return Results.BadRequest(new { error = "Busca muito longa." });
            var users = await db.Users.AsNoTracking()
                .Where(user => user.Id != userId && (search == "" || user.Name.Contains(search)))
                .OrderBy(user => user.Name).ThenBy(user => user.Id)
                .Take(50)
                .Select(user => new { user.Id, user.Name })
                .ToListAsync(ct);
            var ids = users.Select(user => user.Id).ToArray();
            var privateIds = await db.SocialProfiles.AsNoTracking()
                .Where(profile => ids.Contains(profile.UserId) && profile.IsPrivate)
                .Select(profile => profile.UserId).ToListAsync(ct);
            var follows = await db.SocialFollows.AsNoTracking()
                .Where(follow => follow.FollowerId == userId && ids.Contains(follow.FollowedId))
                .ToListAsync(ct);
            return Results.Ok(users.Select(user => new
            {
                user.Id, user.Name, IsPrivate = privateIds.Contains(user.Id),
                Relationship = follows.FirstOrDefault(follow => follow.FollowedId == user.Id) is { } follow
                    ? (follow.Accepted ? "following" : "pending") : null
            }));
        });

        social.MapPut("/privacy", async (
            PrivacyRequest request, ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var userId = Auth.UserId(principal);
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var profile = await db.SocialProfiles.FindAsync([userId], ct);
            if (profile is null) db.SocialProfiles.Add(new SocialProfile { UserId = userId, IsPrivate = request.IsPrivate });
            else profile.IsPrivate = request.IsPrivate;
            if (!request.IsPrivate)
            {
                var pending = await db.SocialFollows
                    .Where(follow => follow.FollowedId == userId && !follow.Accepted).ToListAsync(ct);
                foreach (var follow in pending) follow.Accepted = true;
            }
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return Results.NoContent();
        });

        social.MapPost("/follows/{id:long}", async (
            long id, ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var userId = Auth.UserId(principal);
            if (userId == id) return Results.BadRequest(new { error = "Você não pode seguir a si mesmo." });
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            if (!await db.Users.AnyAsync(user => user.Id == id, ct)) return Results.NotFound();
            var existing = await db.SocialFollows.FindAsync([userId, id], ct);
            if (existing is null)
            {
                var isPrivate = await db.SocialProfiles
                    .Where(profile => profile.UserId == id)
                    .Select(profile => profile.IsPrivate).SingleOrDefaultAsync(ct);
                db.SocialFollows.Add(new SocialFollow
                {
                    FollowerId = userId, FollowedId = id, Accepted = !isPrivate, CreatedAt = DateTimeOffset.UtcNow
                });
                await db.SaveChangesAsync(ct);
            }
            await tx.CommitAsync(ct);
            return Results.NoContent();
        });

        social.MapDelete("/follows/{id:long}", async (
            long id, ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var follow = await db.SocialFollows.FindAsync([Auth.UserId(principal), id], ct);
            if (follow is not null)
            {
                db.SocialFollows.Remove(follow);
                await db.SaveChangesAsync(ct);
            }
            return Results.NoContent();
        });

        social.MapGet("/requests", async (ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var userId = Auth.UserId(principal);
            var requests = await (from follow in db.SocialFollows.AsNoTracking()
                                  join user in db.Users.AsNoTracking() on follow.FollowerId equals user.Id
                                  where follow.FollowedId == userId && !follow.Accepted
                                  select new { user.Id, user.Name }).ToListAsync(ct);
            return Results.Ok(requests);
        });

        social.MapGet("/feed", async (
            ClaimsPrincipal principal, BoraFrangoDbContext db, ILoggerFactory loggerFactory, CancellationToken ct) =>
        {
            var userId = Auth.UserId(principal);
            var authorIds = await db.SocialFollows.AsNoTracking()
                .Where(follow => follow.FollowerId == userId && follow.Accepted)
                .Select(follow => follow.FollowedId).ToListAsync(ct);
            authorIds.Add(userId);
            var authors = await db.Users.AsNoTracking()
                .Where(user => authorIds.Contains(user.Id))
                .Select(user => new { user.Id, user.Name }).ToDictionaryAsync(user => user.Id, user => user.Name, ct);
            var records = await db.SyncRecords.AsNoTracking()
                .Where(record => authorIds.Contains(record.UserId) && !record.Deleted &&
                    (record.Kind == "workout" || record.Kind == "training-group" || record.Kind == "exercise"))
                .ToListAsync(ct);
            var groups = new Dictionary<(long, string), string>();
            var exercises = new Dictionary<(long, string), string>();
            foreach (var record in records.Where(record => record.Kind is "training-group" or "exercise"))
            {
                using var document = JsonDocument.Parse(record.Json);
                var name = StringProperty(document.RootElement, "name");
                if (name is null) continue;
                (record.Kind == "exercise" ? exercises : groups)[(record.UserId, record.EntityId)] = name;
            }

            var logger = loggerFactory.CreateLogger("SocialFeed");
            var posts = new List<FeedPost>();
            var completedWeeks = new Dictionary<(long UserId, DateOnly Week), DateTimeOffset>();
            var brasilia = TimeZoneInfo.FindSystemTimeZoneById("America/Sao_Paulo");
            foreach (var record in records.Where(record => record.Kind == "workout"))
            {
                using var document = JsonDocument.Parse(record.Json);
                var root = document.RootElement;
                if (StringProperty(root, "status") != "completed") continue;
                if (!DateTimeOffset.TryParse(StringProperty(root, "endedAt"), out var endedAt))
                {
                    logger.LogWarning("Completed workout {WorkoutId} has no valid completion date.", record.EntityId);
                    continue;
                }
                var groupNames = new List<string>();
                if (root.TryGetProperty("trainingGroupNames", out var savedNames) && savedNames.ValueKind == JsonValueKind.Array)
                {
                    foreach (var name in savedNames.EnumerateArray())
                        if (name.ValueKind == JsonValueKind.String && name.GetString() is { Length: > 0 } text)
                            groupNames.Add(text);
                }
                else if (root.TryGetProperty("trainingGroupIds", out var groupIds) && groupIds.ValueKind == JsonValueKind.Array)
                {
                    foreach (var groupId in groupIds.EnumerateArray())
                    {
                        if (groupId.ValueKind == JsonValueKind.String &&
                            groups.TryGetValue((record.UserId, groupId.GetString()!), out var name))
                            groupNames.Add(name);
                    }
                }
                var entries = new List<WorkoutPostExercise>();
                if (root.TryGetProperty("exercises", out var workoutExercises) && workoutExercises.ValueKind == JsonValueKind.Array)
                {
                    foreach (var entry in workoutExercises.EnumerateArray())
                    {
                        if (entry.ValueKind != JsonValueKind.Object) continue;
                        var exerciseId = StringProperty(entry, "exerciseId");
                        string? name = null;
                        if (entry.TryGetProperty("exerciseSnapshot", out var snapshot) && snapshot.ValueKind == JsonValueKind.Object)
                            name = StringProperty(snapshot, "name");
                        if (name is null && exerciseId is not null)
                            exercises.TryGetValue((record.UserId, exerciseId), out name);
                        if (name is null) continue;
                        int? sets = entry.TryGetProperty("seriesCount", out var count) &&
                            count.ValueKind == JsonValueKind.Number && count.TryGetInt32(out var value) ? value : null;
                        double? weight = entry.TryGetProperty("maxWeight", out var maximum) &&
                            maximum.ValueKind == JsonValueKind.Number && maximum.TryGetDouble(out var amount) ? amount : null;
                        entries.Add(new WorkoutPostExercise(name, sets, weight));
                    }
                }
                posts.Add(new FeedPost(record.EntityId, record.UserId, authors.GetValueOrDefault(record.UserId, ""),
                    endedAt, "workout", groupNames, entries));
                if (endedAt <= DateTimeOffset.UtcNow)
                {
                    var local = TimeZoneInfo.ConvertTime(endedAt, brasilia);
                    var date = DateOnly.FromDateTime(local.DateTime);
                    var week = date.AddDays(-((int)date.DayOfWeek + 6) % 7);
                    var key = (record.UserId, week);
                    if (!completedWeeks.TryGetValue(key, out var first) || endedAt < first)
                        completedWeeks[key] = endedAt;
                }
            }
            foreach (var author in completedWeeks.GroupBy(item => item.Key.UserId))
            {
                DateOnly? previous = null;
                var streak = 0;
                foreach (var week in author.OrderBy(item => item.Key.Week))
                {
                    streak = previous?.AddDays(7) == week.Key.Week ? streak + 1 : 1;
                    previous = week.Key.Week;
                    if (streak % 4 == 0)
                        posts.Add(new FeedPost($"streak:{week.Key.Week:yyyy-MM-dd}", author.Key,
                            authors.GetValueOrDefault(author.Key, ""), week.Value, "streak", [], [], Weeks: streak));
                }
            }
            var shares = await db.CatalogShares.AsNoTracking()
                .Where(share => share.Active && authorIds.Contains(share.OwnerId)).ToListAsync(ct);
            foreach (var share in shares)
            {
                using var document = JsonDocument.Parse(share.Json);
                var catalogName = document.RootElement.TryGetProperty("catalog", out var catalog)
                    ? StringProperty(catalog, "name") : null;
                if (catalogName is not null)
                    posts.Add(new FeedPost($"catalog:{share.Id}", share.OwnerId,
                        authors.GetValueOrDefault(share.OwnerId, ""), share.UpdatedAt, "catalog", [], [],
                        CatalogId: share.Id, CatalogName: catalogName));
            }
            return Results.Ok(posts.OrderByDescending(post => post.EndedAt).Take(100));
        });

        social.MapPost("/requests/{id:long}/approve", async (
            long id, ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var follow = await db.SocialFollows.FindAsync([id, Auth.UserId(principal)], ct);
            if (follow is null || follow.Accepted) return Results.NotFound();
            follow.Accepted = true;
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });

        social.MapDelete("/requests/{id:long}", async (
            long id, ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var follow = await db.SocialFollows.FindAsync([id, Auth.UserId(principal)], ct);
            if (follow is null || follow.Accepted) return Results.NotFound();
            db.SocialFollows.Remove(follow);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    private static string? StringProperty(JsonElement element, string property) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty(property, out var value) &&
        value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private sealed record WorkoutPostExercise(string Name, int? Sets, double? MaxWeight);
    private sealed record FeedPost(
        string Id, long AuthorId, string AuthorName, DateTimeOffset EndedAt,
        string Kind, List<string> Groups, List<WorkoutPostExercise> Exercises,
        string? CatalogId = null, string? CatalogName = null, int? Weeks = null);
}
