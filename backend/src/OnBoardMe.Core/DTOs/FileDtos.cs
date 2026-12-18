namespace OnBoardMe.Core.DTOs;

public sealed record AttachmentDto(
    int Id,
    string FileName,
    string ContentType,
    long SizeBytes,
    DateTime CreatedAtUtc,
    string DownloadUrl,
    string? PreviewUrl);

public sealed record AvatarDto(string AvatarUrl);
