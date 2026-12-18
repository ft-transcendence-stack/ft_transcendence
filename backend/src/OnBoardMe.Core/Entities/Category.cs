using OnBoardMe.Core.Common;

namespace OnBoardMe.Core.Entities;

/// <summary>
/// Represents a structured knowledge base category for classifying articles.
/// </summary>
public class Category : BaseEntity
{
    public string Name { get; set; } = string.Empty;
    public string Slug { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;

    public ICollection<Article> Articles { get; set; } = new List<Article>();
}

