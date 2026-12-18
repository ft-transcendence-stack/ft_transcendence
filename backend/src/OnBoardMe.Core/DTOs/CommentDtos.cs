using System.ComponentModel.DataAnnotations;

namespace OnBoardMe.Core.DTOs;

/// <summary>
/// Data Transfer Object for returning article comment details.
/// </summary>
public record CommentResponseDto(
    int Id,
    int ArticleId,
    string Content,
    int AuthorId,
    string? AuthorUsername,
    string? AuthorAvatarUrl,
    DateTime CreatedAtUtc,
    DateTime? UpdatedAtUtc
);

/// <summary>
/// Data Transfer Object for posting a new comment on an article.
/// </summary>
public record CreateCommentDto(
    [Required, MinLength(1), MaxLength(2000)]
    string Content
);

/// <summary>
/// Data Transfer Object for editing an existing comment.
/// </summary>
public record UpdateCommentDto(
    [Required, MinLength(1), MaxLength(2000)]
    string Content
);

