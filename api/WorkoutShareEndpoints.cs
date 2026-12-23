using System.Security.Claims;
using System.Text.Json;
using BoraFrango.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace BoraFrango.Api;

public static class WorkoutShareEndpoints
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly HashSet<string> Muscles =
        ["chest", "upper-back", "lower-back", "shoulders", "biceps", "triceps", "forearms",
         "core", "quadriceps", "hamstrings", "adductors", "glutes", "calves"];

    public sealed record Content(string Kind, string? CatalogName, string EndedAt,
        List<Group> Groups, List<string> TrainingGroupIds, List<Item> Exercises, Cardio? Cardio, string? StartedAt = null);
    public sealed record Group(string Id, string Name, List<string> Regions);
    public sealed record Exercise(string Id, string Name, List<string> TrainingGroupIds, List<string> TargetRegions,
        List<string> MuscleGroups, string Movement, string? Equipment, string? EquipmentCategory);
    public sealed record Item(Exercise Exercise, int SeriesCount, double MaxWeight);
    public sealed record Cardio(string Type, double DurationMinutes, double? DistanceKm, double? Calories,
        double? AverageHeartRate, string? Intensity);

    public static void MapWorkoutShares(this WebApplication app)
    {
        var shares = app.MapGroup("/api/workout-shares").WithTags("Workout shares");
        shares.MapPost("/", async (Content content, ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            if (!Valid(content)) return Results.BadRequest(new { error = "Treino inválido para compartilhamento." });
            var share = new WorkoutShare
            {
                Id = Guid.NewGuid().ToString(),
                OwnerId = Auth.UserId(principal),
                Json = JsonSerializer.Serialize(content, JsonOptions)
            };
            db.WorkoutShares.Add(share);
            await db.SaveChangesAsync(ct);
            return Results.Ok(new { share.Id });
        });

        shares.MapGet("/{id:guid}", async (Guid id, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var record = await (from share in db.WorkoutShares.AsNoTracking()
                                join user in db.Users.AsNoTracking() on share.OwnerId equals user.Id
                                where share.Id == id.ToString()
                                select new { share.Id, share.OwnerId, OwnerName = user.Name, share.Json })
                .SingleOrDefaultAsync(ct);
            return record is null ? Results.NotFound() : Results.Ok(new
            {
                record.Id, record.OwnerId, record.OwnerName,
                Content = JsonSerializer.Deserialize<Content>(record.Json, JsonOptions)
            });
        });

        shares.MapDelete("/{id:guid}", async (Guid id, ClaimsPrincipal principal, BoraFrangoDbContext db, CancellationToken ct) =>
        {
            var share = await db.WorkoutShares.FindAsync([id.ToString()], ct);
            if (share is null || share.OwnerId != Auth.UserId(principal)) return Results.NotFound();
            db.WorkoutShares.Remove(share);
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        });
    }

    private static bool Text(string? value, int max) => !string.IsNullOrWhiteSpace(value) && value.Length <= max;
    private static bool OptionalText(string? value, int max) => value is null || value.Length <= max;
    private static bool NonNegative(double? value) => value is null || (double.IsFinite(value.Value) && value >= 0);

    private static bool Valid(Content? content)
    {
        if (content is null || content.Kind is not ("strength" or "cardio") ||
            !OptionalText(content.CatalogName, 150) || !DateTimeOffset.TryParse(content.EndedAt, out _) ||
            (content.StartedAt is not null && !DateTimeOffset.TryParse(content.StartedAt, out _)) ||
            content.Groups is null || content.Groups.Count > 100 || content.TrainingGroupIds is null ||
            content.TrainingGroupIds.Count > 100 || content.Exercises is null || content.Exercises.Count > 500)
            return false;
        if (content.Groups.Any(group => group is null || !Text(group.Id, 200) || !Text(group.Name, 150) ||
            group.Regions is null || group.Regions.Count > 100 || group.Regions.Any(region => !Text(region, 150))) ||
            content.Groups.Select(group => group.Id).Distinct().Count() != content.Groups.Count)
            return false;
        var groups = content.Groups.Select(group => group.Id).ToHashSet();
        if (content.TrainingGroupIds.Any(id => !groups.Contains(id)) ||
            content.TrainingGroupIds.Distinct().Count() != content.TrainingGroupIds.Count) return false;
        if (content.Exercises.Any(item => item?.Exercise is not { } exercise ||
            !Text(exercise.Id, 200) || !Text(exercise.Name, 150) ||
            exercise.TrainingGroupIds is null || exercise.TrainingGroupIds.Count > 100 ||
            exercise.TrainingGroupIds.Any(id => !groups.Contains(id)) ||
            exercise.TargetRegions is null || exercise.TargetRegions.Count > 100 ||
            exercise.TargetRegions.Any(region => !Text(region, 150)) ||
            exercise.MuscleGroups is null || exercise.MuscleGroups.Count > Muscles.Count ||
            exercise.MuscleGroups.Any(muscle => !Muscles.Contains(muscle)) ||
            exercise.Movement is not ("push" or "pull" or "legs" or "core" or "unclassified") ||
            !OptionalText(exercise.Equipment, 150) ||
            exercise.EquipmentCategory is not (null or "machine" or "free" or "bodyweight") ||
            item.SeriesCount < 1 || item.SeriesCount > 10000 || !double.IsFinite(item.MaxWeight) || item.MaxWeight < 0))
            return false;
        if (content.Kind == "strength") return content.Cardio is null && content.Exercises.Count > 0;
        var cardio = content.Cardio;
        return content.Exercises.Count == 0 && content.Groups.Count == 0 && content.TrainingGroupIds.Count == 0 && cardio is not null &&
            cardio.Type is "caminhada" or "corrida" or "bicicleta" or "eliptico" or "remador" or "escada" or "outro" &&
            double.IsFinite(cardio.DurationMinutes) && cardio.DurationMinutes > 0 &&
            NonNegative(cardio.DistanceKm) && NonNegative(cardio.Calories) && NonNegative(cardio.AverageHeartRate) &&
            cardio.Intensity is null or "leve" or "moderada" or "intensa";
    }
}
