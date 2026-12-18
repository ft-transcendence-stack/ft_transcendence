using OnBoardMe.Core.Common;
using OnBoardMe.Core.Enums;

namespace OnBoardMe.Core.Entities;

/// <summary>
/// Represents a friendship request or connection between two users.
/// </summary>
public class Friendship : BaseEntity
{
    public int RequesterId { get; set; }
    public User? Requester { get; set; }

    public int AddresseeId { get; set; }
    public User? Addressee { get; set; }

    public FriendshipStatus Status { get; set; } = FriendshipStatus.Pending;
}

