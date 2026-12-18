using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using OnBoardMe.Api.Extensions;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;
using OnBoardMe.Core.Interfaces;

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
            return Unauthorized(new { message = "Authentication token is missing or invalid." });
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
            return Unauthorized(new { message = "Authentication token is missing or invalid." });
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
            return Unauthorized(new { message = "Authentication token is missing or invalid." });
        }

        if (currentUserId.Value == targetUserId)
        {
            return BadRequest(new { message = "You cannot send a friend request to yourself." });
        }

        var targetUser = await _unitOfWork.Users.GetByIdAsync(targetUserId, cancellationToken);
        if (targetUser is null)
        {
            return NotFound(new { message = $"User with ID {targetUserId} not found." });
        }

        var existing = await _unitOfWork.Friendships.GetFriendshipBetweenAsync(currentUserId.Value, targetUserId, cancellationToken);
        if (existing is not null)
        {
            switch (existing.Status)
            {
                case FriendshipStatus.Accepted:
                    return Conflict(new { message = "You are already friends with this user." });

                case FriendshipStatus.Blocked:
                    return StatusCode(StatusCodes.Status403Forbidden, new { message = "Cannot send a friend request to this user." });

                case FriendshipStatus.Pending:
                    var pendingMessage = existing.RequesterId == currentUserId.Value
                        ? "A friend request to this user is already pending."
                        : "This user has already sent you a friend request. Accept it instead.";
                    return Conflict(new { message = pendingMessage });

                case FriendshipStatus.Declined:
                    existing.RequesterId = currentUserId.Value;
                    existing.AddresseeId = targetUserId;
                    existing.Status = FriendshipStatus.Pending;
                    existing.CreatedAtUtc = DateTime.UtcNow;
                    existing.UpdatedAtUtc = null;
                    _unitOfWork.Friendships.Update(existing);
                    await _unitOfWork.SaveChangesAsync(cancellationToken);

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
        await _unitOfWork.SaveChangesAsync(cancellationToken);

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
    public async Task<IActionResult> AcceptFriendRequest(int requestId, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Unauthorized(new { message = "Authentication token is missing or invalid." });
        }

        var friendship = await _unitOfWork.Friendships.GetByIdWithUsersAsync(requestId, cancellationToken);
        if (friendship is null)
        {
            return NotFound(new { message = $"Friend request with ID {requestId} not found." });
        }

        if (friendship.AddresseeId != currentUserId.Value)
        {
            return Forbid();
        }

        if (friendship.Status != FriendshipStatus.Pending)
        {
            return BadRequest(new { message = $"Cannot accept a request with status '{friendship.Status}'." });
        }

        friendship.Status = FriendshipStatus.Accepted;
        friendship.UpdatedAtUtc = DateTime.UtcNow;

        _unitOfWork.Friendships.Update(friendship);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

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
    public async Task<IActionResult> DeclineFriendRequest(int requestId, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Unauthorized(new { message = "Authentication token is missing or invalid." });
        }

        var friendship = await _unitOfWork.Friendships.GetByIdAsync(requestId, cancellationToken);
        if (friendship is null)
        {
            return NotFound(new { message = $"Friend request with ID {requestId} not found." });
        }

        if (friendship.AddresseeId != currentUserId.Value)
        {
            return Forbid();
        }

        if (friendship.Status != FriendshipStatus.Pending)
        {
            return BadRequest(new { message = $"Cannot decline a request with status '{friendship.Status}'." });
        }

        friendship.Status = FriendshipStatus.Declined;
        friendship.UpdatedAtUtc = DateTime.UtcNow;

        _unitOfWork.Friendships.Update(friendship);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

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
    public async Task<IActionResult> CancelFriendRequest(int requestId, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Unauthorized(new { message = "Authentication token is missing or invalid." });
        }

        var friendship = await _unitOfWork.Friendships.GetByIdAsync(requestId, cancellationToken);
        if (friendship is null)
        {
            return NotFound(new { message = $"Friend request with ID {requestId} not found." });
        }

        if (friendship.RequesterId != currentUserId.Value)
        {
            return Forbid();
        }

        if (friendship.Status != FriendshipStatus.Pending)
        {
            return BadRequest(new { message = "Only pending friend requests can be cancelled." });
        }

        _unitOfWork.Friendships.Delete(friendship);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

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
    public async Task<IActionResult> RemoveFriend(int friendUserId, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Unauthorized(new { message = "Authentication token is missing or invalid." });
        }

        var friendship = await _unitOfWork.Friendships.GetFriendshipBetweenAsync(currentUserId.Value, friendUserId, cancellationToken);
        if (friendship is null || friendship.Status != FriendshipStatus.Accepted)
        {
            return NotFound(new { message = "Friendship not found." });
        }

        _unitOfWork.Friendships.Delete(friendship);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        _logger.LogInformation("User {UserId} removed friend {FriendUserId}", currentUserId.Value, friendUserId);
        return NoContent();
    }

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

