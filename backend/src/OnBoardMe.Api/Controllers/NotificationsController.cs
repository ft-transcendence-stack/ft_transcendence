using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using OnBoardMe.Api.Extensions;
using OnBoardMe.Api.Hubs;
using OnBoardMe.Api.Services;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Interfaces;

namespace OnBoardMe.Api.Controllers;

/// <summary>
/// Web API controller managing user notifications, unread counts, and read/unread state transitions.
/// </summary>
[ApiController]
[Route("api/[controller]")]
[Authorize]
public class NotificationsController : ControllerBase
{
    private readonly IUnitOfWork _unitOfWork;
    private readonly IHubContext<NotificationHub> _hubContext;

    public NotificationsController(IUnitOfWork unitOfWork, IHubContext<NotificationHub> hubContext)
    {
        _unitOfWork = unitOfWork;
        _hubContext = hubContext;
    }

    /// <summary>
    /// Retrieves paginated notifications for the authenticated user, optionally filtered by read state.
    /// </summary>
    [HttpGet]
    [ProducesResponseType(typeof(PagedResponseDto<NotificationDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> GetNotifications(
        [FromQuery] bool? isRead,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        CancellationToken cancellationToken = default)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var (items, totalCount) = await _unitOfWork.Notifications.GetUserNotificationsAsync(
            currentUserId.Value,
            isRead,
            page,
            pageSize,
            cancellationToken
        );

        var mapped = items.Select(NotificationService.MapToDto).ToList();
        var safePage = page > 0 ? page : 1;
        var safePageSize = pageSize > 0 ? (pageSize > 50 ? 50 : pageSize) : 20;

        return Ok(PagedResponseDto<NotificationDto>.Create(mapped, totalCount, safePage, safePageSize));
    }

    /// <summary>
    /// Returns the count of unread notifications for the authenticated user.
    /// </summary>
    [HttpGet("unread-count")]
    [ProducesResponseType(typeof(UnreadNotificationCountDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> GetUnreadCount(CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var count = await _unitOfWork.Notifications.GetUnreadCountAsync(currentUserId.Value, cancellationToken);
        return Ok(new UnreadNotificationCountDto(count));
    }

    /// <summary>
    /// Marks a single notification as read and syncs the updated state across connected tabs.
    /// </summary>
    [HttpPatch("{id:int}/read")]
    [ProducesResponseType(typeof(NotificationDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> MarkAsRead(int id, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var notification = await _unitOfWork.Notifications.GetByIdAsync(id, cancellationToken);
        if (notification is null)
        {
            return Problem($"Notification with ID {id} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        if (notification.UserId != currentUserId.Value)
        {
            return Forbid();
        }

        if (!notification.IsRead)
        {
            notification.IsRead = true;
            notification.ReadAtUtc = DateTime.UtcNow;
            notification.UpdatedAtUtc = DateTime.UtcNow;
            await _unitOfWork.SaveChangesAsync(cancellationToken);

            await _hubContext.Clients.Group($"user_{currentUserId.Value}")
                .SendAsync("NotificationRead", new { id = notification.Id, readAtUtc = notification.ReadAtUtc }, cancellationToken);
        }

        return Ok(NotificationService.MapToDto(notification));
    }

    /// <summary>
    /// Marks all unread notifications for the authenticated user as read.
    /// </summary>
    [HttpPatch("read-all")]
    [ProducesResponseType(typeof(MarkedAsReadCountDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> MarkAllAsRead(CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var count = await _unitOfWork.Notifications.MarkAllAsReadAsync(currentUserId.Value, cancellationToken);
        if (count > 0)
        {
            await _hubContext.Clients.Group($"user_{currentUserId.Value}")
                .SendAsync("AllNotificationsRead", new { markedAsRead = count }, cancellationToken);
        }

        return Ok(new MarkedAsReadCountDto(count));
    }

    /// <summary>
    /// Deletes a notification belonging to the authenticated user.
    /// </summary>
    [HttpDelete("{id:int}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteNotification(int id, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var notification = await _unitOfWork.Notifications.GetByIdAsync(id, cancellationToken);
        if (notification is null)
        {
            return Problem($"Notification with ID {id} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        if (notification.UserId != currentUserId.Value)
        {
            return Forbid();
        }

        _unitOfWork.Notifications.Delete(notification);
        await _unitOfWork.SaveChangesAsync(cancellationToken);
        await _hubContext.Clients.Group($"user_{currentUserId.Value}")
            .SendAsync("NotificationDeleted", new { id }, cancellationToken);

        return NoContent();
    }
}

