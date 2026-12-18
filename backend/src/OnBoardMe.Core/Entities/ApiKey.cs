using OnBoardMe.Core.Common;

namespace OnBoardMe.Core.Entities;

/// <summary>
/// Represents an API key for authenticating third-party consumers of the public API.
/// </summary>
public class ApiKey : BaseEntity
{
    public string KeyHash { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
    public int RateLimitPerMinute { get; set; } = 60;
    public DateTime? LastUsedAtUtc { get; set; }

    public int OwnerId { get; set; }
    public User? Owner { get; set; }
}

