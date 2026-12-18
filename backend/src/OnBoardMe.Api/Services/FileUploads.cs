using System.Text;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;

namespace OnBoardMe.Api.Services;

public static class FileUploads
{
    public const int MaxAttachmentSize = 10 * 1024 * 1024;
    public const int MaxAvatarSize = 2 * 1024 * 1024;
    public const int MaxMultipartSize = 11 * 1024 * 1024;
    public const string DefaultAvatarUrl = "/api/files/avatars/default";

    public static string AvatarUrl(int userId) => $"/api/files/avatars/{userId}";

    public static string DisplayAvatar(string? avatarUrl) => string.IsNullOrEmpty(avatarUrl) ? DefaultAvatarUrl : avatarUrl;

    public static bool CanPreview(string contentType) => contentType is "image/png" or "image/jpeg" or "image/webp";

    public static async Task<FileAttachment?> ReadAsync(
        IFormFile file, int userId, AttachmentType type, CancellationToken cancellationToken)
    {
        var limit = type == AttachmentType.Avatar ? MaxAvatarSize : MaxAttachmentSize;
        var name = Path.GetFileName(file.FileName.Replace('\\', '/')).Trim();
        if (file.Length < 1 || file.Length > limit || name.Length is < 1 or > 255 || name.Any(char.IsControl))
        {
            return null;
        }

        using var buffer = new MemoryStream((int)file.Length);
        await file.CopyToAsync(buffer, cancellationToken);
        var content = buffer.ToArray();
        var mime = DetectContentType(Path.GetExtension(name).ToLowerInvariant(), content);
        if (mime is null || (type == AttachmentType.Avatar && !CanPreview(mime)))
        {
            return null;
        }

        return new FileAttachment
        {
            OriginalFileName = name,
            StoredFileName = Guid.NewGuid().ToString("N"),
            ContentType = mime,
            Content = content,
            FileSizeBytes = content.LongLength,
            UploaderId = userId,
            Type = type,
            CreatedAtUtc = DateTime.UtcNow
        };
    }

    private static string? DetectContentType(string extension, ReadOnlySpan<byte> content) => extension switch
    {
        ".png" when content.Length >= 45 &&
            content.StartsWith(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }) &&
            content[12..16].SequenceEqual("IHDR"u8) &&
            content[^8..^4].SequenceEqual("IEND"u8) => "image/png",
        ".jpg" or ".jpeg" when content.Length >= 8 &&
            content.StartsWith(new byte[] { 255, 216, 255 }) &&
            content.EndsWith(new byte[] { 255, 217 }) => "image/jpeg",
        ".webp" when content.Length >= 20 && content.StartsWith("RIFF"u8) &&
            content[8..12].SequenceEqual("WEBP"u8) &&
            (content[12..16].SequenceEqual("VP8 "u8) ||
             content[12..16].SequenceEqual("VP8L"u8) ||
             content[12..16].SequenceEqual("VP8X"u8)) => "image/webp",
        ".pdf" when content.StartsWith("%PDF-"u8) &&
            content[Math.Max(0, content.Length - 1024)..].LastIndexOf("%%EOF"u8) >= 0 => "application/pdf",
        ".txt" when IsPlainText(content) => "text/plain",
        _ => null
    };

    private static bool IsPlainText(ReadOnlySpan<byte> content)
    {
        while (!content.IsEmpty)
        {
            if (Rune.DecodeFromUtf8(content, out var character, out var consumed) != System.Buffers.OperationStatus.Done ||
                (Rune.IsControl(character) && character.Value is not ('\r' or '\n' or '\t')))
            {
                return false;
            }

            content = content[consumed..];
        }

        return true;
    }
}
