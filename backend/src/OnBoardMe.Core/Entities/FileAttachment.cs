using OnBoardMe.Core.Common;
using OnBoardMe.Core.Enums;

namespace OnBoardMe.Core.Entities;

/// <summary>
/// Represents a validated and securely stored file attachment or user avatar.
/// </summary>
public class FileAttachment : BaseEntity
{
    public string OriginalFileName { get; set; } = string.Empty;
    public string StoredFileName { get; set; } = string.Empty;
    public string FilePath { get; set; } = string.Empty;
    public string ContentType { get; set; } = string.Empty;
    public long FileSizeBytes { get; set; }
    public byte[]? Content { get; set; }
    public AttachmentType Type { get; set; } = AttachmentType.ArticleAttachment;

    public int UploaderId { get; set; }
    public User? Uploader { get; set; }

    public int? ArticleId { get; set; }
    public Article? Article { get; set; }
}

