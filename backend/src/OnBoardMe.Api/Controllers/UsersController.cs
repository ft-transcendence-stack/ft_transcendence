using System.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using OnBoardMe.Api.Extensions;
using OnBoardMe.Api.Services;
using OnBoardMe.Core.Common;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Enums;
using OnBoardMe.Core.Interfaces;
using OnBoardMe.Infrastructure.Data;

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
            FileUploads.DisplayAvatar(u.AvatarUrl),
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
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var user = await _unitOfWork.Users.GetByIdAsync(currentUserId.Value, cancellationToken);
        if (user is null)
        {
            return Problem("User not found.", statusCode: StatusCodes.Status404NotFound);
        }

        return Ok(MapToUserResponseDto(user));
    }

    /// <summary>
    /// Updates the authenticated user's username or avatar URL.
    /// Passing an empty avatar URL restores the default avatar. Use the avatar endpoint to upload an image.
    /// </summary>
    [HttpPut("me")]
    [ProducesResponseType(typeof(UserResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UpdateMyProfile(
        [FromBody] UpdateProfileDto dto,
        [FromServices] OnBoardMeDbContext context,
        CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var user = await _unitOfWork.Users.GetByIdAsync(currentUserId.Value, cancellationToken);
        if (user is null)
        {
            return Problem("User not found.", statusCode: StatusCodes.Status404NotFound);
        }

        if (dto.Username is not null)
        {
            var trimmedUsername = dto.Username.Trim();
            if (trimmedUsername.Length < 3 || trimmedUsername.Length > 50)
            {
                return Problem("Username must be between 3 and 50 characters.", statusCode: StatusCodes.Status400BadRequest);
            }

            if (!string.Equals(user.Username, trimmedUsername, StringComparison.OrdinalIgnoreCase))
            {
                if (await _unitOfWork.Users.ExistsByUsernameAsync(trimmedUsername, cancellationToken))
                {
                    return Problem("Username is already taken by another user.", statusCode: StatusCodes.Status409Conflict);
                }

                user.Username = trimmedUsername;
            }
        }

        var changeAvatar = dto.AvatarUrl is not null &&
            !string.Equals(dto.AvatarUrl.Trim(), user.AvatarUrl, StringComparison.Ordinal);
        if (changeAvatar)
        {
            var trimmedAvatar = dto.AvatarUrl!.Trim();
            if (trimmedAvatar.Length == 0 || trimmedAvatar == FileUploads.DefaultAvatarUrl)
            {
                user.AvatarUrl = null;
            }
            else if (!IsValidAvatarUrl(trimmedAvatar) ||
                     trimmedAvatar.StartsWith("/api/files/avatars/", StringComparison.OrdinalIgnoreCase))
            {
                return Problem("AvatarUrl must be an HTTP(S) URL or a relative path outside the managed avatar endpoints.",
                    statusCode: StatusCodes.Status400BadRequest);
            }
            else
            {
                user.AvatarUrl = trimmedAvatar;
            }
        }

        user.UpdatedAtUtc = DateTime.UtcNow;
        if (changeAvatar)
        {
            await using var transaction = await context.Database.BeginTransactionAsync(cancellationToken);
            context.Entry(user).Property(user => user.AvatarUrl).IsModified = true;
            await _unitOfWork.SaveChangesAsync(cancellationToken);
            await context.FileAttachments.Where(file => file.Type == AttachmentType.Avatar && file.UploaderId == user.Id)
                .ExecuteDeleteAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
        }
        else
        {
            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }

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
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var user = await _unitOfWork.Users.GetProfileWithDetailsAsync(id, cancellationToken);
        if (user is null)
        {
            return Problem($"User with ID {id} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        var friendship = currentUserId.Value == id
            ? null
            : await _unitOfWork.Friendships.GetFriendshipBetweenAsync(currentUserId.Value, id, cancellationToken);

        var profile = new UserProfileDto(
            user.Id,
            user.Username,
            FileUploads.DisplayAvatar(user.AvatarUrl),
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
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> UpdateUserRole(
        int id,
        [FromBody] UpdateUserRoleDto dto,
        [FromServices] OnBoardMeDbContext context,
        CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId == id)
        {
            return Problem("Administrators cannot change their own role.", statusCode: StatusCodes.Status400BadRequest);
        }

        if (!Enum.IsDefined(dto.Role))
        {
            return Problem("Invalid role specified.", statusCode: StatusCodes.Status400BadRequest);
        }

        await using var transaction = await context.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
        try
        {
            var stillAdmin = await context.Users.AnyAsync(
                user => user.Id == currentUserId && user.Role == UserRole.Admin, cancellationToken);
            if (!stillAdmin)
            {
                return Forbid();
            }

            var user = await _unitOfWork.Users.GetByIdAsync(id, cancellationToken);
            if (user is null)
            {
                return Problem($"User with ID {id} not found.", statusCode: StatusCodes.Status404NotFound);
            }

            user.Role = dto.Role;
            user.UpdatedAtUtc = DateTime.UtcNow;
            await _unitOfWork.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);

            _logger.LogInformation("Admin {AdminId} updated user {TargetUserId} role to {Role}.", currentUserId, id, dto.Role);
            return Ok(MapToUserResponseDto(user));
        }
        catch (PostgresException exception) when (exception.SqlState == PostgresErrorCodes.SerializationFailure)
        {
            return Problem("Roles changed concurrently. Try again.", statusCode: StatusCodes.Status409Conflict);
        }
        catch (DbUpdateException exception) when (exception.InnerException is PostgresException
               { SqlState: PostgresErrorCodes.SerializationFailure })
        {
            return Problem("Roles changed concurrently. Try again.", statusCode: StatusCodes.Status409Conflict);
        }
    }

    private static bool IsValidAvatarUrl(string url)
    {
        if (url.Any(character => char.IsControl(character) || character == '\\'))
        {
            return false;
        }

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
            FileUploads.DisplayAvatar(user.AvatarUrl),
            user.Role,
            user.IsOnline,
            user.CreatedAtUtc
        );
    }
}

