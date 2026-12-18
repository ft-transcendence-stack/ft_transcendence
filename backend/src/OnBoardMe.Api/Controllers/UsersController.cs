using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using OnBoardMe.Api.Extensions;
using OnBoardMe.Core.Common;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Interfaces;

namespace OnBoardMe.Api.Controllers;

/// <summary>
/// Web API controller managing user discovery, profiles, avatars, and administrative role management.
/// </summary>
[ApiController]
[Route("api/[controller]")]
[Authorize]
public class UsersController : ControllerBase
{
    private readonly IUnitOfWork _unitOfWork;
    private readonly ILogger<UsersController> _logger;

    public UsersController(IUnitOfWork unitOfWork, ILogger<UsersController> logger)
    {
        _unitOfWork = unitOfWork;
        _logger = logger;
    }

    /// <summary>
    /// Searches and lists users with pagination for user discovery and friend lookup.
    /// </summary>
    [HttpGet]
    [ProducesResponseType(typeof(PagedResponseDto<UserSummaryDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> SearchUsers(
        [FromQuery] string? query,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 10,
        CancellationToken cancellationToken = default)
    {
        var (items, totalCount) = await _unitOfWork.Users.SearchUsersAsync(query, page, pageSize, cancellationToken);

        var mapped = items.Select(u => new UserSummaryDto(
            u.Id,
            u.Username,
            u.AvatarUrl,
            u.Role,
            u.IsOnline
        )).ToList();

        var safePage = page > 0 ? page : 1;
        var safePageSize = pageSize > 0 ? (pageSize > 50 ? 50 : pageSize) : 10;

        return Ok(PagedResponseDto<UserSummaryDto>.Create(mapped, totalCount, safePage, safePageSize));
    }

    /// <summary>
    /// Retrieves the authenticated user's full profile details.
    /// </summary>
    [HttpGet("me")]
    [ProducesResponseType(typeof(UserResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetMyProfile(CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Unauthorized(new { message = "Authentication token is missing or invalid." });
        }

        var user = await _unitOfWork.Users.GetByIdAsync(currentUserId.Value, cancellationToken);
        if (user is null)
        {
            return NotFound(new { message = "User not found." });
        }

        return Ok(MapToUserResponseDto(user));
    }

    /// <summary>
    /// Updates the authenticated user's username or avatar URL.
    /// Passing an empty avatar URL resets the avatar back to the default state (null).
    /// </summary>
    [HttpPut("me")]
    [ProducesResponseType(typeof(UserResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> UpdateMyProfile([FromBody] UpdateProfileDto dto, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Unauthorized(new { message = "Authentication token is missing or invalid." });
        }

        var user = await _unitOfWork.Users.GetByIdAsync(currentUserId.Value, cancellationToken);
        if (user is null)
        {
            return NotFound(new { message = "User not found." });
        }

        if (dto.Username is not null)
        {
            var trimmedUsername = dto.Username.Trim();
            if (trimmedUsername.Length < 3 || trimmedUsername.Length > 50)
            {
                return BadRequest(new { message = "Username must be between 3 and 50 characters." });
            }

            if (!string.Equals(user.Username, trimmedUsername, StringComparison.OrdinalIgnoreCase))
            {
                if (await _unitOfWork.Users.ExistsByUsernameAsync(trimmedUsername, cancellationToken))
                {
                    return Conflict(new { message = "Username is already taken by another user." });
                }

                user.Username = trimmedUsername;
            }
        }

        if (dto.AvatarUrl is not null)
        {
            var trimmedAvatar = dto.AvatarUrl.Trim();
            if (trimmedAvatar.Length == 0)
            {
                user.AvatarUrl = null;
            }
            else if (!IsValidAvatarUrl(trimmedAvatar))
            {
                return BadRequest(new { message = "AvatarUrl must be a valid HTTP(S) URL or a relative path starting with '/'." });
            }
            else
            {
                user.AvatarUrl = trimmedAvatar;
            }
        }

        user.UpdatedAtUtc = DateTime.UtcNow;
        _unitOfWork.Users.Update(user);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        _logger.LogInformation("User {UserId} updated their profile.", user.Id);
        return Ok(MapToUserResponseDto(user));
    }

    /// <summary>
    /// Retrieves a user's public profile including published article count and friendship status with the caller.
    /// </summary>
    [HttpGet("{id:int}")]
    [ProducesResponseType(typeof(UserProfileDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetUserProfile(int id, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Unauthorized(new { message = "Authentication token is missing or invalid." });
        }

        var user = await _unitOfWork.Users.GetProfileWithDetailsAsync(id, cancellationToken);
        if (user is null)
        {
            return NotFound(new { message = $"User with ID {id} not found." });
        }

        var friendship = currentUserId.Value == id
            ? null
            : await _unitOfWork.Friendships.GetFriendshipBetweenAsync(currentUserId.Value, id, cancellationToken);

        var profile = new UserProfileDto(
            user.Id,
            user.Username,
            user.AvatarUrl,
            user.Role,
            user.IsOnline,
            user.CreatedAtUtc,
            user.Articles.Count,
            friendship?.Status
        );

        return Ok(profile);
    }

    /// <summary>
    /// Updates a user's application role. Restricted to Administrators.
    /// </summary>
    [Authorize(Roles = AppRoles.Admin)]
    [HttpPatch("{id:int}/role")]
    [ProducesResponseType(typeof(UserResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UpdateUserRole(int id, [FromBody] UpdateUserRoleDto dto, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId == id)
        {
            return BadRequest(new { message = "Administrators cannot change their own role." });
        }

        if (!Enum.IsDefined(dto.Role))
        {
            return BadRequest(new { message = "Invalid role specified." });
        }

        var user = await _unitOfWork.Users.GetByIdAsync(id, cancellationToken);
        if (user is null)
        {
            return NotFound(new { message = $"User with ID {id} not found." });
        }

        user.Role = dto.Role;
        user.UpdatedAtUtc = DateTime.UtcNow;
        _unitOfWork.Users.Update(user);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        _logger.LogInformation("Admin {AdminId} updated user {TargetUserId} role to {Role}.", currentUserId, id, dto.Role);
        return Ok(MapToUserResponseDto(user));
    }

    private static bool IsValidAvatarUrl(string url)
    {
        if (url.StartsWith('/') && !url.StartsWith("//"))
        {
            return true;
        }

        return Uri.TryCreate(url, UriKind.Absolute, out var uri) &&
               (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps);
    }

    private static UserResponseDto MapToUserResponseDto(Core.Entities.User user)
    {
        return new UserResponseDto(
            user.Id,
            user.Username,
            user.Email,
            user.AvatarUrl,
            user.Role,
            user.IsOnline,
            user.CreatedAtUtc
        );
    }
}

