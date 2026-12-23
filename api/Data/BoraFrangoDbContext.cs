using Microsoft.EntityFrameworkCore;

namespace BoraFrango.Api.Data;

public sealed class BoraFrangoDbContext(DbContextOptions<BoraFrangoDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<SyncRecord> SyncRecords => Set<SyncRecord>();
    public DbSet<StoredImage> Images => Set<StoredImage>();
    public DbSet<SocialProfile> SocialProfiles => Set<SocialProfile>();
    public DbSet<SocialFollow> SocialFollows => Set<SocialFollow>();
    public DbSet<CatalogShare> CatalogShares => Set<CatalogShare>();
    public DbSet<CatalogSubscription> CatalogSubscriptions => Set<CatalogSubscription>();
    public DbSet<WorkoutShare> WorkoutShares => Set<WorkoutShare>();

    protected override void OnModelCreating(ModelBuilder model)
    {
        model.Entity<User>()
            .HasIndex(user => user.GoogleSubject)
            .IsUnique();

        model.Entity<SyncRecord>()
            .HasKey(record => new { record.UserId, record.Kind, record.EntityId });

        model.Entity<SyncRecord>()
            .HasOne<User>()
            .WithMany()
            .HasForeignKey(record => record.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        model.Entity<StoredImage>()
            .HasKey(image => new { image.UserId, image.Id });

        model.Entity<StoredImage>()
            .HasOne<User>()
            .WithMany()
            .HasForeignKey(image => image.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        model.Entity<SocialProfile>().HasKey(profile => profile.UserId);
        model.Entity<SocialProfile>().HasOne<User>().WithOne()
            .HasForeignKey<SocialProfile>(profile => profile.UserId).OnDelete(DeleteBehavior.Cascade);

        model.Entity<SocialFollow>().HasKey(follow => new { follow.FollowerId, follow.FollowedId });
        model.Entity<SocialFollow>().HasOne<User>().WithMany()
            .HasForeignKey(follow => follow.FollowerId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<SocialFollow>().HasOne<User>().WithMany()
            .HasForeignKey(follow => follow.FollowedId).OnDelete(DeleteBehavior.Cascade);

        model.Entity<CatalogShare>().HasKey(share => share.Id);
        model.Entity<CatalogShare>().HasOne<User>().WithMany()
            .HasForeignKey(share => share.OwnerId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<CatalogShare>().HasIndex(share => new { share.OwnerId, share.SourceId })
            .IsUnique().HasFilter("\"Active\" = 1");
        model.Entity<CatalogSubscription>().HasKey(item => new { item.UserId, item.ShareId });
        model.Entity<CatalogSubscription>().HasOne<User>().WithMany()
            .HasForeignKey(item => item.UserId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<CatalogSubscription>().HasOne<CatalogShare>().WithMany()
            .HasForeignKey(item => item.ShareId).OnDelete(DeleteBehavior.Cascade);
        model.Entity<WorkoutShare>().HasKey(share => share.Id);
        model.Entity<WorkoutShare>().HasOne<User>().WithMany()
            .HasForeignKey(share => share.OwnerId).OnDelete(DeleteBehavior.Cascade);
    }
}

public sealed class WorkoutShare
{
    public required string Id { get; set; }
    public long OwnerId { get; set; }
    public required string Json { get; set; }
}

public sealed class CatalogShare
{
    public required string Id { get; set; }
    public long OwnerId { get; set; }
    public required string SourceId { get; set; }
    public required string Json { get; set; }
    public bool Active { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
}

public sealed class CatalogSubscription
{
    public long UserId { get; set; }
    public required string ShareId { get; set; }
}

public sealed class SocialProfile
{
    public long UserId { get; set; }
    public bool IsPrivate { get; set; }
}

public sealed class SocialFollow
{
    public long FollowerId { get; set; }
    public long FollowedId { get; set; }
    public bool Accepted { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
}

public sealed class User
{
    public long Id { get; set; }
    public required string GoogleSubject { get; set; }
    public required string Name { get; set; }
    public string? Email { get; set; }
    public string? PictureUrl { get; set; }
}

public sealed class SyncRecord
{
    public long UserId { get; set; }
    public required string Kind { get; set; }
    public required string EntityId { get; set; }
    public required string Json { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public bool Deleted { get; set; }
}

public sealed class StoredImage
{
    public long UserId { get; set; }
    public required string Id { get; set; }
    public required string FileName { get; set; }
    public required string MimeType { get; set; }
}
