using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using OnBoardMe.Api.Extensions;
using OnBoardMe.Api.Services;

namespace OnBoardMe.Api.Hubs;

/// <summary>
/// SignalR hub providing real-time event broadcasting for articles, live comments, online presence, and notifications.
/// </summary>
public class NotificationHub : Hub
{
    private readonly PresenceService _presenceService;
    private readonly ILogger<NotificationHub> _logger;

    public NotificationHub(PresenceService presenceService, ILogger<NotificationHub> logger)
    {
        _presenceService = presenceService;
        _logger = logger;
    }

    public override async Task OnConnectedAsync()
    {
        var userId = Context.User?.GetUserId();
        if (userId.HasValue)
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, $"user_{userId.Value}");
            await _presenceService.HandleConnectedAsync(userId.Value, Context.ConnectionId);
            _logger.LogInformation("Authenticated user {UserId} connected to NotificationHub: {ConnectionId}", userId.Value, Context.ConnectionId);
        }
        else
        {
            _logger.LogInformation("Anonymous client connected to NotificationHub: {ConnectionId}", Context.ConnectionId);
        }

        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        var userId = Context.User?.GetUserId();
        if (userId.HasValue)
        {
            await _presenceService.HandleDisconnectedAsync(userId.Value, Context.ConnectionId);
            _logger.LogInformation("Authenticated user {UserId} disconnected from NotificationHub: {ConnectionId}", userId.Value, Context.ConnectionId);
        }
        else
        {
            _logger.LogInformation("Anonymous client disconnected from NotificationHub: {ConnectionId}", Context.ConnectionId);
        }

        await base.OnDisconnectedAsync(exception);
    }

    /// <summary>
    /// Join a specific article discussion room for real-time live comments.
    /// </summary>
    public async Task JoinArticleRoom(string articleId)
    {
        if (string.IsNullOrWhiteSpace(articleId))
        {
            return;
        }

        await Groups.AddToGroupAsync(Context.ConnectionId, $"article_{articleId.Trim()}");
    }

    /// <summary>
    /// Leave a specific article discussion room.
    /// </summary>
    public async Task LeaveArticleRoom(string articleId)
    {
        if (string.IsNullOrWhiteSpace(articleId))
        {
            return;
        }

        await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"article_{articleId.Trim()}");
    }

    /// <summary>
    /// Returns the IDs of all accepted friends who are currently online.
    /// </summary>
    [Authorize]
    public async Task<IReadOnlyList<int>> GetOnlineFriends()
    {
        var userId = Context.User?.GetUserId();
        if (!userId.HasValue)
        {
            throw new HubException("Unauthorized.");
        }

        return await _presenceService.GetOnlineFriendIdsAsync(userId.Value);
    }
}
