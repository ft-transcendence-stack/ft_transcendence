using System.ComponentModel.DataAnnotations;
using OnBoardMe.Core.Enums;

namespace OnBoardMe.Core.DTOs;

/// <summary>
/// Data Transfer Object for user registration requests.
/// </summary>
public record RegisterRequestDto(
    [Required, MinLength(3), MaxLength(50)]
    string Username,

    [Required, EmailAddress, MaxLength(256)]
    string Email,

    [Required, MinLength(6), MaxLength(100)]
    string Password
);

/// <summary>
/// Data Transfer Object for user login requests.
/// </summary>
public record LoginRequestDto(
    [Required, EmailAddress]
    string Email,

    [Required]
    string Password
);

/// <summary>
/// Data Transfer Object returned upon successful authentication.
/// </summary>
public record AuthResponseDto(
    string Token,
    int Id,
    string Username,
    string Email,
    UserRole Role,
    string? AvatarUrl
);

/// <summary>
/// Data Transfer Object for current authenticated user details.
/// </summary>
public record CurrentUserDto(
    int Id,
    string Username,
    string Email,
    UserRole Role,
    string? AvatarUrl,
    bool IsOnline,
    DateTime CreatedAtUtc
);

