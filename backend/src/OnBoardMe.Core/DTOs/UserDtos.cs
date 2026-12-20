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

/// <summary>
/// Data Transfer Object for administrator user-management listings.
/// </summary>
public record AdminUserDto(
    int Id,
    string Username,
    string Email,
    string? AvatarUrl,
    UserRole Role,
    bool IsOnline,
    DateTime CreatedAtUtc,
    int ArticleCount,
    int CommentCount
);

/// <summary>
/// Data Transfer Object for an administrator creating a user account.
/// </summary>
public record AdminCreateUserDto(
    [Required, MinLength(3), MaxLength(50)]
    string Username,

    [Required, EmailAddress, MaxLength(256)]
    string Email,

    [Required, MinLength(12), MaxLength(100)]
    string Password,

    UserRole Role = UserRole.Member
);

/// <summary>
/// Data Transfer Object for an administrator editing a user's identity fields.
/// </summary>
public record AdminUpdateUserDto(
    [Required, MinLength(3), MaxLength(50)]
    string Username,

    [Required, EmailAddress, MaxLength(256)]
    string Email
);
