using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using OnBoardMe.Api.Extensions;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;
using OnBoardMe.Core.Interfaces;
using OnBoardMe.Infrastructure.Data.Configurations;

namespace OnBoardMe.Api.Controllers;

/// <summary>
/// Web API controller managing friendships, friend requests, and friend list operations.
/// </summary>
[ApiController]
[Route("api/[controller]")]
[Authorize]
public class FriendsController : ControllerBase
{
    private readonly IUnitOfWork _unitOfWork;
    private readonly ILogger<FriendsController> _logger;

    public FriendsController(IUnitOfWork unitOfWork, ILogger<FriendsController> logger)
    {
        _unitOfWork = unitOfWork;
        _logger = logger;
    }

    /// <summary>
    /// Lists all accepted friends of the authenticated user along with their online status.
    /// </summary>
    [HttpGet]
    [ProducesResponseType(typeof(IEnumerable<FriendDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> GetFriends(CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var friendships = await _unitOfWork.Friendships.GetFriendsAsync(currentUserId.Value, cancellationToken);
        var friends = friendships
            .Select(f => MapToFriendDto(f, currentUserId.Value))
            .Where(dto => dto is not null)
            .Cast<FriendDto>();

        return Ok(friends);
    }

    /// <summary>
    /// Retrieves incoming and outgoing pending friend requests for the authenticated user.
    /// </summary>
    [HttpGet("requests")]
    [ProducesResponseType(typeof(FriendRequestsSummaryDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> GetFriendRequests(CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var incoming = await _unitOfWork.Friendships.GetIncomingRequestsAsync(currentUserId.Value, cancellationToken);
        var outgoing = await _unitOfWork.Friendships.GetOutgoingRequestsAsync(currentUserId.Value, cancellationToken);

        var summary = new FriendRequestsSummaryDto(
            incoming.Select(MapToFriendRequestDto).ToList(),
            outgoing.Select(MapToFriendRequestDto).ToList()
        );

        return Ok(summary);
    }

    /// <summary>
    /// Sends a friend request to another user.
    /// </summary>
    [HttpPost("requests/{targetUserId:int}")]
    [ProducesResponseType(typeof(FriendRequestDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SendFriendRequest(int targetUserId, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        if (currentUserId.Value == targetUserId)
        {
            return Problem("You cannot send a friend request to yourself.", statusCode: StatusCodes.Status400BadRequest);
        }

        var targetUser = await _unitOfWork.Users.GetByIdAsync(targetUserId, cancellationToken);
        if (targetUser is null)
        {
            return Problem($"User with ID {targetUserId} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        var existing = await _unitOfWork.Friendships.GetFriendshipBetweenAsync(currentUserId.Value, targetUserId, cancellationToken);
        if (existing is not null)
        {
            switch (existing.Status)
            {
                case FriendshipStatus.Accepted:
                    return Problem("You are already friends with this user.", statusCode: StatusCodes.Status409Conflict);

                case FriendshipStatus.Blocked:
                    return Problem("Cannot send a friend request to this user.", statusCode: StatusCodes.Status403Forbidden);

                case FriendshipStatus.Pending:
                    var pendingMessage = existing.RequesterId == currentUserId.Value
                        ? "A friend request to this user is already pending."
                        : "This user has already sent you a friend request. Accept it instead.";
                    return Problem(pendingMessage, statusCode: StatusCodes.Status409Conflict);

                case FriendshipStatus.Declined:
                    existing.RequesterId = currentUserId.Value;
                    existing.AddresseeId = targetUserId;
                    existing.Status = FriendshipStatus.Pending;
                    existing.CreatedAtUtc = DateTime.UtcNow;
                    existing.UpdatedAtUtc = null;
                    if (!await TrySaveAsync(cancellationToken))
                    {
                        return FriendshipConflict();
                    }

                    var reRequested = await _unitOfWork.Friendships.GetByIdWithUsersAsync(existing.Id, cancellationToken);
                    _logger.LogInformation("User {RequesterId} re-sent friend request {RequestId} to {AddresseeId}",
                        currentUserId.Value, existing.Id, targetUserId);
                    return StatusCode(StatusCodes.Status201Created, MapToFriendRequestDto(reRequested ?? existing));
            }
        }

        var friendship = new Friendship
        {
            RequesterId = currentUserId.Value,
            AddresseeId = targetUserId,
            Status = FriendshipStatus.Pending,
            CreatedAtUtc = DateTime.UtcNow
        };

        await _unitOfWork.Friendships.AddAsync(friendship, cancellationToken);
        if (!await TrySaveAsync(cancellationToken))
        {
            return FriendshipConflict();
        }

        var created = await _unitOfWork.Friendships.GetByIdWithUsersAsync(friendship.Id, cancellationToken);
        _logger.LogInformation("User {RequesterId} sent friend request {RequestId} to {AddresseeId}",
            currentUserId.Value, friendship.Id, targetUserId);

        return StatusCode(StatusCodes.Status201Created, MapToFriendRequestDto(created ?? friendship));
    }

    /// <summary>
    /// Accepts a pending incoming friend request. Only the recipient (addressee) may accept.
    /// </summary>
    [HttpPost("requests/{requestId:int}/accept")]
    [ProducesResponseType(typeof(FriendDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> AcceptFriendRequest(int requestId, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var friendship = await _unitOfWork.Friendships.GetByIdWithUsersAsync(requestId, cancellationToken);
        if (friendship is null)
        {
            return Problem($"Friend request with ID {requestId} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        if (friendship.AddresseeId != currentUserId.Value)
        {
            return Forbid();
        }

        if (friendship.Status != FriendshipStatus.Pending)
        {
            return Problem($"Cannot accept a request with status '{friendship.Status}'.", statusCode: StatusCodes.Status400BadRequest);
        }

        friendship.Status = FriendshipStatus.Accepted;
        friendship.UpdatedAtUtc = DateTime.UtcNow;

        if (!await TrySaveAsync(cancellationToken))
        {
            return FriendshipConflict();
        }

        _logger.LogInformation("User {UserId} accepted friend request {RequestId}", currentUserId.Value, requestId);

        var friendDto = MapToFriendDto(friendship, currentUserId.Value);
        return Ok(friendDto);
    }

    /// <summary>
    /// Declines a pending incoming friend request. Only the recipient (addressee) may decline.
    /// </summary>
    [HttpPost("requests/{requestId:int}/decline")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> DeclineFriendRequest(int requestId, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var friendship = await _unitOfWork.Friendships.GetByIdAsync(requestId, cancellationToken);
        if (friendship is null)
        {
            return Problem($"Friend request with ID {requestId} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        if (friendship.AddresseeId != currentUserId.Value)
        {
            return Forbid();
        }

        if (friendship.Status != FriendshipStatus.Pending)
        {
            return Problem($"Cannot decline a request with status '{friendship.Status}'.", statusCode: StatusCodes.Status400BadRequest);
        }

        friendship.Status = FriendshipStatus.Declined;
        friendship.UpdatedAtUtc = DateTime.UtcNow;

        if (!await TrySaveAsync(cancellationToken))
        {
            return FriendshipConflict();
        }

        _logger.LogInformation("User {UserId} declined friend request {RequestId}", currentUserId.Value, requestId);
        return NoContent();
    }

    /// <summary>
    /// Cancels an outgoing pending friend request. Only the original requester may cancel.
    /// </summary>
    [HttpDelete("requests/{requestId:int}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> CancelFriendRequest(int requestId, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var friendship = await _unitOfWork.Friendships.GetByIdAsync(requestId, cancellationToken);
        if (friendship is null)
        {
            return Problem($"Friend request with ID {requestId} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        if (friendship.RequesterId != currentUserId.Value)
        {
            return Forbid();
        }

        if (friendship.Status != FriendshipStatus.Pending)
        {
            return Problem("Only pending friend requests can be cancelled.", statusCode: StatusCodes.Status400BadRequest);
        }

        _unitOfWork.Friendships.Delete(friendship);
        if (!await TrySaveAsync(cancellationToken))
        {
            return FriendshipConflict();
        }

        _logger.LogInformation("User {UserId} cancelled outgoing friend request {RequestId}", currentUserId.Value, requestId);
        return NoContent();
    }

    /// <summary>
    /// Removes an existing friend from the authenticated user's friend list.
    /// </summary>
    [HttpDelete("{friendUserId:int}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> RemoveFriend(int friendUserId, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var friendship = await _unitOfWork.Friendships.GetFriendshipBetweenAsync(currentUserId.Value, friendUserId, cancellationToken);
        if (friendship is null || friendship.Status != FriendshipStatus.Accepted)
        {
            return Problem("Friendship not found.", statusCode: StatusCodes.Status404NotFound);
        }

        _unitOfWork.Friendships.Delete(friendship);
        if (!await TrySaveAsync(cancellationToken))
        {
            return FriendshipConflict();
        }

        _logger.LogInformation("User {UserId} removed friend {FriendUserId}", currentUserId.Value, friendUserId);
        return NoContent();
    }

    private async Task<bool> TrySaveAsync(CancellationToken cancellationToken)
    {
        try
        {
            await _unitOfWork.SaveChangesAsync(cancellationToken);
            return true;
        }
        catch (DbUpdateConcurrencyException)
        {
            return false;
        }
        catch (DbUpdateException exception) when (exception.InnerException is PostgresException
               { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: FriendshipConfiguration.UserPairIndex })
        {
            return false;
        }
    }

    private ObjectResult FriendshipConflict() =>
        Problem("The friendship changed. Refresh and try again.", statusCode: StatusCodes.Status409Conflict);

    private static FriendDto? MapToFriendDto(Friendship f, int currentUserId)
    {
        var otherUser = f.RequesterId == currentUserId ? f.Addressee : f.Requester;
        if (otherUser is null)
        {
            return null;
        }

        return new FriendDto(
            f.Id,
            otherUser.Id,
            otherUser.Username,
            otherUser.AvatarUrl,
            otherUser.IsOnline,
            f.UpdatedAtUtc ?? f.CreatedAtUtc
        );
    }

    private static FriendRequestDto MapToFriendRequestDto(Friendship f)
    {
        return new FriendRequestDto(
            f.Id,
            f.RequesterId,
            f.Requester?.Username ?? string.Empty,
            f.Requester?.AvatarUrl,
            f.AddresseeId,
            f.Addressee?.Username ?? string.Empty,
            f.Addressee?.AvatarUrl,
            f.Status,
            f.CreatedAtUtc
        );
    }
}

