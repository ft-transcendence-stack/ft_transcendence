using Microsoft.AspNetCore.SignalR;
using OnBoardMe.Api.Hubs;
using OnBoardMe.Core.Interfaces;

namespace OnBoardMe.Api.Services;

/// <summary>
/// Coordinates real-time user presence updates across SignalR hubs, PostgreSQL state, and friend notifications.
/// </summary>
public class PresenceService
{
    private readonly IPresenceTracker _presenceTracker;
    private readonly IUnitOfWork _unitOfWork;
    private readonly IHubContext<NotificationHub> _notificationHub;
    private readonly IHubContext<ChatHub> _chatHub;
    private readonly ILogger<PresenceService> _logger;

    public PresenceService(
        IPresenceTracker presenceTracker,
        IUnitOfWork unitOfWork,
        IHubContext<NotificationHub> notificationHub,
        IHubContext<ChatHub> chatHub,
        ILogger<PresenceService> logger)
    {
        _presenceTracker = presenceTracker;
        _unitOfWork = unitOfWork;
        _notificationHub = notificationHub;
        _chatHub = chatHub;
        _logger = logger;
    }

    public Task HandleConnectedAsync(int userId, string connectionId)
    {
        return _presenceTracker.RunTransitionAsync(userId, async () =>
        {
            if (!_presenceTracker.UserConnected(userId, connectionId))
            {
                return;
            }

            try
            {
                await SetUserOnlineStateAsync(userId, isOnline: true);
                await BroadcastPresenceToFriendsAsync(userId, isOnline: true);
            }
            catch
            {
                _presenceTracker.UserDisconnected(userId, connectionId);
                throw;
            }
        });
    }

    public Task HandleDisconnectedAsync(int userId, string connectionId)
    {
        return _presenceTracker.RunTransitionAsync(userId, async () =>
        {
            if (!_presenceTracker.UserDisconnected(userId, connectionId))
            {
                return;
            }

            await SetUserOnlineStateAsync(userId, isOnline: false);
            await BroadcastPresenceToFriendsAsync(userId, isOnline: false);
        });
    }

    public async Task<IReadOnlyList<int>> GetOnlineFriendIdsAsync(int userId, CancellationToken cancellationToken = default)
    {
        var friendships = await _unitOfWork.Friendships.GetFriendsAsync(userId, cancellationToken);
        var friendIds = friendships
            .Select(f => f.RequesterId == userId ? f.AddresseeId : f.RequesterId)
            .Distinct();

        return friendIds
            .Where(friendId => _presenceTracker.IsUserOnline(friendId))
            .ToList();
    }

    private async Task SetUserOnlineStateAsync(int userId, bool isOnline)
    {
        var user = await _unitOfWork.Users.GetByIdAsync(userId);
        if (user is null)
        {
            return;
        }

        if (user.IsOnline != isOnline)
        {
            user.IsOnline = isOnline;
            user.UpdatedAtUtc = DateTime.UtcNow;
            await _unitOfWork.SaveChangesAsync();
            _logger.LogInformation("User {UserId} presence changed to {Status}", userId, isOnline ? "Online" : "Offline");
        }
    }

    private async Task BroadcastPresenceToFriendsAsync(int userId, bool isOnline)
    {
        var friendships = await _unitOfWork.Friendships.GetFriendsAsync(userId);
        if (friendships.Count == 0)
        {
            return;
        }

        var eventName = isOnline ? "UserOnline" : "UserOffline";
        var payload = new { userId, isOnline, timestampUtc = DateTime.UtcNow };

        var notificationGroups = friendships
            .Select(f => $"user_{(f.RequesterId == userId ? f.AddresseeId : f.RequesterId)}")
            .Distinct()
            .ToList();

        var chatGroups = friendships
            .Select(f => $"chat_user_{(f.RequesterId == userId ? f.AddresseeId : f.RequesterId)}")
            .Distinct()
            .ToList();

        await Task.WhenAll(
            _notificationHub.Clients.Groups(notificationGroups).SendAsync(eventName, payload),
            _chatHub.Clients.Groups(chatGroups).SendAsync(eventName, payload)
        );
    }
}

