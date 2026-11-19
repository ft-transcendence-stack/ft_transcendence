namespace OnBoardMe.Core.DTOs;

/// <summary>
/// Data Transfer Object for returning article details.
/// </summary>
public record ArticleResponseDto(
    int Id,
    string Title,
    string Content,
    string Category,
    int AuthorId,
    string? AuthorUsername,
    DateTime CreatedAtUtc,
    DateTime? UpdatedAtUtc,
    int CommentCount
);

/// <summary>
/// Data Transfer Object for creating a new article.
/// </summary>
public record CreateArticleDto(
    string Title,
    string Content,
    string Category,
    int AuthorId
);

/// <summary>
/// Data Transfer Object for updating an existing article.
/// </summary>
public record UpdateArticleDto(
    string Title,
    string Content,
    string Category
);

