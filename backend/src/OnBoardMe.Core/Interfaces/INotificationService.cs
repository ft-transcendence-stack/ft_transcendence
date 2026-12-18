using OnBoardMe.Core.Enums;

namespace OnBoardMe.Core.Interfaces;

/// <summary>
/// Service interface for creating persistent notifications and pushing them to connected clients in real time.
/// </summary>
public interface INotificationService
{
    Task NotifyUserAsync(
        int userId,
        string title,
        string message,
        NotificationType type,
        string? relatedEntityType = null,
        int? relatedEntityId = null,
        CancellationToken cancellationToken = default
    );

    Task NotifyUsersAsync(
        IEnumerable<int> userIds,
        string title,
        string message,
        NotificationType type,
        string? relatedEntityType = null,
        int? relatedEntityId = null,
        CancellationToken cancellationToken = default
    );

    Task NotifyAllUsersAsync(
        string title,
        string message,
        NotificationType type,
        string? relatedEntityType = null,
        int? relatedEntityId = null,
        CancellationToken cancellationToken = default
    );
}

