namespace OnBoardMe.Core.Enums;

/// <summary>
/// Categorizes system and user notification events.
/// </summary>
public enum NotificationType
{
    General = 0,
    ArticleCreated = 1,
    ArticleUpdated = 2,
    CommentAdded = 3,
    FriendRequestReceived = 4,
    FriendRequestAccepted = 5,
    SystemAlert = 6
}

