using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using OnBoardMe.Core.Enums;

namespace OnBoardMe.Core.DTOs;

/// <summary>
/// Data Transfer Object for returning detailed article data.
/// </summary>
public record ArticleResponseDto(
    int Id,
    string Title,
    string Content,
    string Category,
    int? CategoryId,
    ArticleStatus Status,
    int ViewCount,
    int AuthorId,
    string? AuthorUsername,
    IReadOnlyList<string> Tags,
    DateTime CreatedAtUtc,
    DateTime? UpdatedAtUtc,
    int CommentCount
);

/// <summary>
/// Data Transfer Object for creating a new article.
/// </summary>
public record CreateArticleDto(
    [Required, MinLength(3), MaxLength(200)]
    string Title,

    [Required]
    string Content,

    [MaxLength(100)]
    string? Category = null,

    int? CategoryId = null,

    ArticleStatus Status = ArticleStatus.Published,

    List<string>? Tags = null
);

/// <summary>
/// Data Transfer Object for updating an existing article.
/// </summary>
public record UpdateArticleDto(
    [Required, MinLength(3), MaxLength(200)]
    string Title,

    [Required]
    string Content,

    [MaxLength(100)]
    string? Category = null,

    int? CategoryId = null,

    ArticleStatus? Status = null,

    List<string>? Tags = null
);

/// <summary>
/// Data Transfer Object for updating an article's publication status.
/// </summary>
public record UpdateArticleStatusDto(
    [property: JsonRequired]
    ArticleStatus Status
);

/// <summary>
/// Data Transfer Object representing advanced article search, filter, sort, and pagination parameters.
/// </summary>
public record ArticleSearchQueryDto(
    string? Query = null,
    string? Category = null,
    int? CategoryId = null,
    string? Tag = null,
    string? SortBy = "newest",
    int Page = 1,
    int PageSize = 10,
    string? SortOrder = null
);
