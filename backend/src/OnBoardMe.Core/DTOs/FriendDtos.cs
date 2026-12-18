using OnBoardMe.Core.Enums;

namespace OnBoardMe.Core.DTOs;

/// <summary>
/// Data Transfer Object for an accepted friend.
/// </summary>
public record FriendDto(
    int FriendshipId,
    int UserId,
    string Username,
    string? AvatarUrl,
    bool IsOnline,
    DateTime FriendsSinceUtc
);

/// <summary>
/// Data Transfer Object for a pending friend request.
/// </summary>
public record FriendRequestDto(
    int RequestId,
    int RequesterId,
    string RequesterUsername,
    string? RequesterAvatarUrl,
    int AddresseeId,
    string AddresseeUsername,
    string? AddresseeAvatarUrl,
    FriendshipStatus Status,
    DateTime CreatedAtUtc
);

/// <summary>
/// Data Transfer Object summarizing both incoming and outgoing friend requests.
/// </summary>
public record FriendRequestsSummaryDto(
    IReadOnlyList<FriendRequestDto> Incoming,
    IReadOnlyList<FriendRequestDto> Outgoing
);

