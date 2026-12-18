using System.ComponentModel.DataAnnotations;
using OnBoardMe.Core.Enums;

namespace OnBoardMe.Core.DTOs;

/// <summary>
/// Data Transfer Object for user profile responses.
/// </summary>
public record UserResponseDto(
    int Id,
    string Username,
    string Email,
    string? AvatarUrl,
    UserRole Role,
    bool IsOnline,
    DateTime CreatedAtUtc
);

/// <summary>
/// Data Transfer Object for public user profile display.
/// </summary>
public record UserProfileDto(
    int Id,
    string Username,
    string? AvatarUrl,
    UserRole Role,
    bool IsOnline,
    DateTime CreatedAtUtc,
    int ArticleCount,
    FriendshipStatus? FriendshipStatusWithCaller
);

/// <summary>
/// Data Transfer Object for user discovery and search results.
/// </summary>
public record UserSummaryDto(
    int Id,
    string Username,
    string? AvatarUrl,
    UserRole Role,
    bool IsOnline
);

/// <summary>
/// Data Transfer Object for updating profile settings.
/// </summary>
public record UpdateProfileDto(
    [MinLength(3), MaxLength(50)]
    string? Username,

    [MaxLength(500)]
    string? AvatarUrl
);

/// <summary>
/// Data Transfer Object for updating a user's application role (Admin only).
/// </summary>
public record UpdateUserRoleDto(
    [Required]
    UserRole Role
);
