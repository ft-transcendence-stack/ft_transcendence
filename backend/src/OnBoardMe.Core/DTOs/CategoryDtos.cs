using System.ComponentModel.DataAnnotations;

namespace OnBoardMe.Core.DTOs;

/// <summary>
/// Data Transfer Object for category responses.
/// </summary>
public record CategoryResponseDto(
    int Id,
    string Name,
    string Slug,
    string Description,
    int ArticleCount,
    DateTime CreatedAtUtc
);

/// <summary>
/// Data Transfer Object for creating or updating a category.
/// </summary>
public record CreateCategoryDto(
    [Required, MinLength(2), MaxLength(100)]
    string Name,

    [MaxLength(120)]
    string? Slug,

    [MaxLength(500)]
    string? Description
);

