using OnBoardMe.Core.Entities;

namespace OnBoardMe.Core.Interfaces;

/// <summary>
/// Repository interface for Notification data access operations.
/// </summary>
public interface INotificationRepository : IRepository<Notification>
{
    Task<(IReadOnlyList<Notification> Items, int TotalCount)> GetUserNotificationsAsync(
        int userId,
        bool? isRead,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default
    );

    Task<int> GetUnreadCountAsync(int userId, CancellationToken cancellationToken = default);
    Task<int> MarkAllAsReadAsync(int userId, CancellationToken cancellationToken = default);
}

