namespace OnBoardMe.Core.Entities;

/// <summary>
/// Join entity representing the many-to-many relationship between Articles and Tags.
/// </summary>
public class ArticleTag
{
    public int ArticleId { get; set; }
    public Article? Article { get; set; }

    public int TagId { get; set; }
    public Tag? Tag { get; set; }

    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

