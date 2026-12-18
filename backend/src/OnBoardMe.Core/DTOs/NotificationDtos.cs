using OnBoardMe.Core.Enums;

namespace OnBoardMe.Core.DTOs;

/// <summary>
/// Data Transfer Object representing a user notification.
/// </summary>
public record NotificationDto(
    int Id,
    int UserId,
    string Title,
    string Message,
    NotificationType Type,
    bool IsRead,
    DateTime CreatedAtUtc,
    DateTime? ReadAtUtc,
    string? RelatedEntityType,
    int? RelatedEntityId
);

/// <summary>
/// Data Transfer Object returning a user's unread notification count.
/// </summary>
public record UnreadNotificationCountDto(int UnreadCount);

/// <summary>Number of messages or notifications marked as read by the current operation.</summary>
public record MarkedAsReadCountDto(int MarkedAsRead);

