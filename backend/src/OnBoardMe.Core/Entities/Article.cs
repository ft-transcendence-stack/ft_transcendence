using OnBoardMe.Core.Common;

namespace OnBoardMe.Core.Entities;

/// <summary>
/// Represents a technical knowledge article or documentation post.
/// </summary>
public class Article : BaseEntity
{
    public string Title { get; set; } = string.Empty;
    public string Content { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;

    public int AuthorId { get; set; }
    public User? Author { get; set; }

    public ICollection<Comment> Comments { get; set; } = new List<Comment>();
}

