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
    SystemAlert = 6,
    ArticleDeleted = 7,
    CommentUpdated = 8,
    CommentDeleted = 9,
    CategoryCreated = 10,
    CategoryUpdated = 11,
    CategoryDeleted = 12,
    ProfileUpdated = 13,
    RoleChanged = 14,
    FriendRequestChanged = 15,
    FriendshipRemoved = 16,
    ChatMessageReceived = 17,
    AttachmentChanged = 18,
    ApiKeyChanged = 19
}
