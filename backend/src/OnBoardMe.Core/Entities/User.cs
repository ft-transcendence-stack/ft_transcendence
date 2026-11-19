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
}

