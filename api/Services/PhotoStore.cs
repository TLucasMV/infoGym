namespace BoraFrango.Api.Services;

public sealed record SavedPhoto(string? FileName, string? MimeType, bool TooLarge);

public sealed class PhotoStore
{
    public const int MaxBytes = 20 * 1024 * 1024;
    private readonly string root;

    public PhotoStore(string root)
    {
        this.root = root;
        Directory.CreateDirectory(root);
    }

    public async Task<SavedPhoto> SaveAsync(long userId, Stream data, CancellationToken cancellationToken)
    {
        using var buffer = new MemoryStream();
        var chunk = new byte[81920];
        int read;
        while ((read = await data.ReadAsync(chunk, cancellationToken)) > 0)
        {
            buffer.Write(chunk, 0, read);
            if (buffer.Length > MaxBytes)
            {
                return new SavedPhoto(null, null, true);
            }
        }

        var bytes = buffer.GetBuffer().AsSpan(0, (int)buffer.Length);
        var (extension, mimeType) = DetectType(bytes);
        if (extension is null || mimeType is null)
        {
            return new SavedPhoto(null, null, false);
        }

        var userDirectory = Path.Combine(root, userId.ToString());
        Directory.CreateDirectory(userDirectory);
        var fileName = $"{Guid.NewGuid():N}{extension}";
        await File.WriteAllBytesAsync(Path.Combine(userDirectory, fileName), buffer.ToArray(), cancellationToken);
        return new SavedPhoto(fileName, mimeType, false);
    }

    public string? GetPath(long userId, string? fileName)
    {
        if (string.IsNullOrWhiteSpace(fileName) || Path.GetFileName(fileName) != fileName)
        {
            return null;
        }

        var path = Path.Combine(root, userId.ToString(), fileName);
        return File.Exists(path) ? path : null;
    }

    public void Delete(long userId, string? fileName)
    {
        var path = GetPath(userId, fileName);
        if (path is not null)
        {
            File.Delete(path);
        }
    }

    private static (string? Extension, string? MimeType) DetectType(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF)
        {
            return (".jpg", "image/jpeg");
        }
        if (bytes.Length >= 8 && bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47)
        {
            return (".png", "image/png");
        }
        if (bytes.Length >= 12 && bytes[..4].SequenceEqual("RIFF"u8) && bytes[8..12].SequenceEqual("WEBP"u8))
        {
            return (".webp", "image/webp");
        }

        return (null, null);
    }
}
