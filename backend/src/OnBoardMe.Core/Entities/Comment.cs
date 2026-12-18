using OnBoardMe.Core.Common;

namespace OnBoardMe.Core.Entities;

/// <summary>
/// Represents a comment or discussion reply on an article.
/// </summary>
public class Comment : BaseEntity
{
    public string Content { get; set; } = string.Empty;

    public int ArticleId { get; set; }
    public Article? Article { get; set; }

    public int AuthorId { get; set; }
    public User? Author { get; set; }
}

