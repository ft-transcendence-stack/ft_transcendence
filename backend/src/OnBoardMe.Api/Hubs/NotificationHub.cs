using Microsoft.AspNetCore.SignalR;

namespace OnBoardMe.Api.Hubs;

/// <summary>
/// SignalR hub providing real-time event broadcasting for articles, comments, and notifications.
/// </summary>
public class NotificationHub : Hub
{
    private readonly ILogger<NotificationHub> _logger;

    public NotificationHub(ILogger<NotificationHub> logger)
    {
        _logger = logger;
    }

    public override async Task OnConnectedAsync()
    {
        _logger.LogInformation("Client connected to NotificationHub: {ConnectionId}", Context.ConnectionId);
        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        _logger.LogInformation("Client disconnected from NotificationHub: {ConnectionId}", Context.ConnectionId);
        await base.OnDisconnectedAsync(exception);
    }

    /// <summary>
    /// Join a specific article discussion room for real-time live comments.
    /// </summary>
    public async Task JoinArticleRoom(string articleId)
    {
        await Groups.AddToGroupAsync(Context.ConnectionId, $"article_{articleId}");
    }

    /// <summary>
    /// Leave a specific article discussion room.
    /// </summary>
    public async Task LeaveArticleRoom(string articleId)
    {
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"article_{articleId}");
    }
}

