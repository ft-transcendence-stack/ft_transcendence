using OnBoardMe.Core.Common;
using OnBoardMe.Core.Enums;

namespace OnBoardMe.Core.Entities;

/// <summary>
/// Represents a technical knowledge article or documentation post.
/// </summary>
public class Article : BaseEntity
{
    public string Title { get; set; } = string.Empty;
    public string Content { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public ArticleStatus Status { get; set; } = ArticleStatus.Published;
    public int ViewCount { get; set; }

    public int? CategoryId { get; set; }
    public Category? CategoryEntity { get; set; }

    public int AuthorId { get; set; }
    public User? Author { get; set; }

    public ICollection<Comment> Comments { get; set; } = new List<Comment>();
    public ICollection<ArticleTag> ArticleTags { get; set; } = new List<ArticleTag>();
    public ICollection<FileAttachment> Attachments { get; set; } = new List<FileAttachment>();
}
