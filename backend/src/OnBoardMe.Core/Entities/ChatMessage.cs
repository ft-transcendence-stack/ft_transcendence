using OnBoardMe.Core.Common;

namespace OnBoardMe.Core.Entities;

/// <summary>
/// Represents a direct 1-on-1 chat message exchanged between two users.
/// </summary>
public class ChatMessage : BaseEntity
{
    public int SenderId { get; set; }
    public User? Sender { get; set; }

    public int ReceiverId { get; set; }
    public User? Receiver { get; set; }

    public string Content { get; set; } = string.Empty;
    public bool IsRead { get; set; }
    public DateTime? ReadAtUtc { get; set; }
}

