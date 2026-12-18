using Microsoft.AspNetCore.SignalR;
using OnBoardMe.Api.Hubs;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;
using OnBoardMe.Core.Interfaces;

namespace OnBoardMe.Api.Services;

/// <summary>
/// Persists in-app notifications in PostgreSQL and pushes them in real time via <see cref="NotificationHub"/>.
/// </summary>
public class NotificationService : INotificationService
{
    private readonly IUnitOfWork _unitOfWork;
    private readonly IHubContext<NotificationHub> _hubContext;
    private readonly ILogger<NotificationService> _logger;

    public NotificationService(
        IUnitOfWork unitOfWork,
        IHubContext<NotificationHub> hubContext,
        ILogger<NotificationService> logger)
    {
        _unitOfWork = unitOfWork;
        _hubContext = hubContext;
        _logger = logger;
    }

    public Task NotifyUserAsync(
        int userId,
        string title,
        string message,
        NotificationType type,
        string? relatedEntityType = null,
        int? relatedEntityId = null,
        CancellationToken cancellationToken = default)
    {
        return NotifyUsersAsync(
            [userId],
            title,
            message,
            type,
            relatedEntityType,
            relatedEntityId,
            cancellationToken);
    }

    public async Task NotifyUsersAsync(
        IEnumerable<int> userIds,
        string title,
        string message,
        NotificationType type,
        string? relatedEntityType = null,
        int? relatedEntityId = null,
        CancellationToken cancellationToken = default)
    {
        var distinctUserIds = userIds.Distinct().ToList();
        if (distinctUserIds.Count == 0)
        {
            return;
        }

        var now = DateTime.UtcNow;
        var notifications = distinctUserIds.Select(userId => new Notification
        {
            UserId = userId,
            Title = Truncate(title, 200),
            Message = Truncate(message, 1000),
            Type = type,
            IsRead = false,
            RelatedEntityType = relatedEntityType,
            RelatedEntityId = relatedEntityId,
            CreatedAtUtc = now
        }).ToList();

        foreach (var notification in notifications)
        {
            await _unitOfWork.Notifications.AddAsync(notification, cancellationToken);
        }

        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var pushTasks = notifications.Select(n =>
        {
            var dto = MapToDto(n);
            return _hubContext.Clients.Group($"user_{n.UserId}")
                .SendAsync("NotificationReceived", dto, cancellationToken);
        });

        await Task.WhenAll(pushTasks);
        _logger.LogInformation("Dispatched {Count} notifications of type {Type}", notifications.Count, type);
    }

    public async Task NotifyAllUsersAsync(
        string title,
        string message,
        NotificationType type,
        string? relatedEntityType = null,
        int? relatedEntityId = null,
        CancellationToken cancellationToken = default)
    {
        var users = await _unitOfWork.Users.GetAllAsync(cancellationToken);
        if (users.Count == 0)
        {
            return;
        }

        await NotifyUsersAsync(
            users.Select(u => u.Id),
            title,
            message,
            type,
            relatedEntityType,
            relatedEntityId,
            cancellationToken);
    }

    public static NotificationDto MapToDto(Notification n)
    {
        return new NotificationDto(
            n.Id,
            n.UserId,
            n.Title,
            n.Message,
            n.Type,
            n.IsRead,
            n.CreatedAtUtc,
            n.ReadAtUtc,
            n.RelatedEntityType,
            n.RelatedEntityId
        );
    }

    private static string Truncate(string value, int maxLength)
    {
        var trimmed = value.Trim();
        return trimmed.Length <= maxLength ? trimmed : trimmed[..maxLength];
    }
}

