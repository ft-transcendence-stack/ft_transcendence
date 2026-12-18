namespace OnBoardMe.Core.Common;

/// <summary>
/// Base entity containing common audit and identity properties.
/// </summary>
public abstract class BaseEntity
{
    public int Id { get; set; }
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime? UpdatedAtUtc { get; set; }
}

