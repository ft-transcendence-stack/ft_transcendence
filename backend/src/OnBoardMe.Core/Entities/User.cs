using OnBoardMe.Core.Common;
using OnBoardMe.Core.Enums;

namespace OnBoardMe.Core.Entities;

/// <summary>
/// Represents a user within the OnBoardMe platform.
/// </summary>
public class User : BaseEntity
{
    public string Username { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string PasswordHash { get; set; } = string.Empty;
    public string? AvatarUrl { get; set; }
    public UserRole Role { get; set; } = UserRole.Member;
    public bool IsOnline { get; set; }

    public ICollection<Article> Articles { get; set; } = new List<Article>();
    public ICollection<Comment> Comments { get; set; } = new List<Comment>();
    public ICollection<Friendship> SentFriendRequests { get; set; } = new List<Friendship>();
    public ICollection<Friendship> ReceivedFriendRequests { get; set; } = new List<Friendship>();
    public ICollection<ChatMessage> SentMessages { get; set; } = new List<ChatMessage>();
    public ICollection<ChatMessage> ReceivedMessages { get; set; } = new List<ChatMessage>();
    public ICollection<Notification> Notifications { get; set; } = new List<Notification>();
    public ICollection<FileAttachment> UploadedFiles { get; set; } = new List<FileAttachment>();
    public ICollection<ApiKey> ApiKeys { get; set; } = new List<ApiKey>();
}
