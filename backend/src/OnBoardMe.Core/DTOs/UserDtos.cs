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
/// Data Transfer Object for user registration.
/// </summary>
public record CreateUserDto(
    string Username,
    string Email,
    string Password
);

