using OnBoardMe.Core.Common;

namespace OnBoardMe.Core.Entities;

/// <summary>
/// Represents a descriptive tag associated with one or more articles.
/// </summary>
public class Tag : BaseEntity
{
    public string Name { get; set; } = string.Empty;
    public string Slug { get; set; } = string.Empty;

    public ICollection<ArticleTag> ArticleTags { get; set; } = new List<ArticleTag>();
}

