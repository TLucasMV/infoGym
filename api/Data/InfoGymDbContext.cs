using Microsoft.EntityFrameworkCore;

namespace InfoGym.Api.Data;

public sealed class InfoGymDbContext(DbContextOptions<InfoGymDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<SyncRecord> SyncRecords => Set<SyncRecord>();
    public DbSet<StoredImage> Images => Set<StoredImage>();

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
    }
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
