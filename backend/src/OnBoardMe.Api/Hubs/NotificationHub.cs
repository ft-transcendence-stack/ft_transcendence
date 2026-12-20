using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using OnBoardMe.Api.Extensions;
using OnBoardMe.Api.Services;
using OnBoardMe.Core.Enums;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Api.Hubs;

/// <summary>
/// SignalR hub providing real-time event broadcasting for articles, live comments, online presence, and notifications.
/// </summary>
public class NotificationHub : Hub
{
    public const string WorkspaceGroup = "workspace_notifications";

    private readonly PresenceService _presenceService;
    private readonly ILogger<NotificationHub> _logger;
    private readonly OnBoardMeDbContext _database;

    public NotificationHub(PresenceService presenceService, ILogger<NotificationHub> logger, OnBoardMeDbContext database)
    {
        _presenceService = presenceService;
        _logger = logger;
        _database = database;
    }

    public override async Task OnConnectedAsync()
    {
        var userId = Context.User?.GetUserId();
        var discussionOnly = Context.GetHttpContext()?.Request.Query["stream"].ToString() == "comments";
        if (!discussionOnly)
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, WorkspaceGroup);
            if (userId.HasValue)
            {
                await Groups.AddToGroupAsync(Context.ConnectionId, $"user_{userId.Value}");
            }
        }

        if (userId.HasValue)
        {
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
        if (!int.TryParse(articleId, out var id) || id <= 0)
        {
            throw new HubException("Invalid article ID.");
        }

        var userId = Context.User?.GetUserId();
        var cancellationToken = Context.ConnectionAborted;
        var article = await _database.Articles.AsNoTracking()
            .SingleOrDefaultAsync(article => article.Id == id, cancellationToken);
        var isAdmin = userId.HasValue && await _database.Users
            .AnyAsync(user => user.Id == userId && user.Role == UserRole.Admin, cancellationToken);
        if (article is null || !ArticleAccess.CanRead(article, userId, isAdmin))
        {
            throw new HubException("Article is not available.");
        }

        await Groups.AddToGroupAsync(Context.ConnectionId, ArticleCommentEvents.ArticleRoom(id), cancellationToken);
        if (userId is int viewerId)
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, ArticleCommentEvents.ViewerRoom(id, viewerId), cancellationToken);
        }
    }

    /// <summary>
    /// Leave a specific article discussion room.
    /// </summary>
    public async Task LeaveArticleRoom(string articleId)
    {
        if (!int.TryParse(articleId, out var id) || id <= 0)
        {
            return;
        }

        await Groups.RemoveFromGroupAsync(Context.ConnectionId, ArticleCommentEvents.ArticleRoom(id));
        if (Context.User?.GetUserId() is int userId)
        {
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, ArticleCommentEvents.ViewerRoom(id, userId));
        }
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
