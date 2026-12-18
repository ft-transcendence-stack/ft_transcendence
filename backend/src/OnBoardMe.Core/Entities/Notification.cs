using OnBoardMe.Core.Common;
using OnBoardMe.Core.Enums;

namespace OnBoardMe.Core.Entities;

/// <summary>
/// Represents an in-app notification delivered to a user.
/// </summary>
public class Notification : BaseEntity
{
    public int UserId { get; set; }
    public User? User { get; set; }

    public string Title { get; set; } = string.Empty;
    public string Message { get; set; } = string.Empty;
    public NotificationType Type { get; set; } = NotificationType.General;
    public bool IsRead { get; set; }
    public bool PendingDelivery { get; set; }
    public DateTime? ReadAtUtc { get; set; }

    public string? RelatedEntityType { get; set; }
    public int? RelatedEntityId { get; set; }
}

