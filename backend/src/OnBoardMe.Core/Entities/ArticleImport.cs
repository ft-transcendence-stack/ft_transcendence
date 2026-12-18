namespace OnBoardMe.Core.Entities;

/// <summary>Tracks a committed bulk import so a retried upload does not create duplicate articles.</summary>
public sealed class ArticleImport
{
    public int UserId { get; set; }
    public string Digest { get; set; } = string.Empty;
    public int ArticleCount { get; set; }
}
