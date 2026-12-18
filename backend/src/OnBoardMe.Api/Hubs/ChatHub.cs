using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using OnBoardMe.Api.Extensions;
using OnBoardMe.Api.Services;
using OnBoardMe.Core.DTOs;

namespace OnBoardMe.Api.Hubs;

/// <summary>
/// Authenticated SignalR hub handling real-time 1-on-1 chat messaging, typing indicators, and read receipts.
/// </summary>
[Authorize]
public class ChatHub : Hub
{
    private readonly PresenceService _presenceService;
    private readonly ChatDispatchService _chatDispatchService;
    private readonly ILogger<ChatHub> _logger;

    public ChatHub(
        PresenceService presenceService,
        ChatDispatchService chatDispatchService,
        ILogger<ChatHub> logger)
    {
        _presenceService = presenceService;
        _chatDispatchService = chatDispatchService;
        _logger = logger;
    }

    public override async Task OnConnectedAsync()
    {
        var userId = Context.User?.GetUserId();
        if (!userId.HasValue)
        {
            Context.Abort();
            return;
        }

        await Groups.AddToGroupAsync(Context.ConnectionId, $"chat_user_{userId.Value}");
        await _presenceService.HandleConnectedAsync(userId.Value, Context.ConnectionId);
        _logger.LogInformation("User {UserId} connected to ChatHub: {ConnectionId}", userId.Value, Context.ConnectionId);

        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        var userId = Context.User?.GetUserId();
        if (userId.HasValue)
        {
            await _presenceService.HandleDisconnectedAsync(userId.Value, Context.ConnectionId);
            _logger.LogInformation("User {UserId} disconnected from ChatHub: {ConnectionId}", userId.Value, Context.ConnectionId);
        }

        await base.OnDisconnectedAsync(exception);
    }

    /// <summary>
    /// Sends a direct message to another user, persists it in PostgreSQL, and broadcasts it in real time.
    /// </summary>
    public async Task<ChatMessageDto> SendMessage(int receiverId, string content)
    {
        var senderId = Context.User?.GetUserId();
        if (!senderId.HasValue)
        {
            throw new HubException("Unauthorized.");
        }

        var result = await _chatDispatchService.SendMessageAsync(senderId.Value, receiverId, content);
        if (!result.Succeeded || result.Message is null)
        {
            throw new HubException(result.ErrorMessage ?? "Failed to send message.");
        }

        return result.Message;
    }

    /// <summary>
    /// Marks all unread messages from a conversation partner as read and notifies the sender in real time.
    /// </summary>
    public async Task<int> MarkAsRead(int partnerId)
    {
        var currentUserId = Context.User?.GetUserId();
        if (!currentUserId.HasValue)
        {
            throw new HubException("Unauthorized.");
        }

        return await _chatDispatchService.MarkConversationAsReadAsync(currentUserId.Value, partnerId);
    }

    /// <summary>
    /// Broadcasts a real-time typing indicator to the recipient.
    /// </summary>
    public async Task SendTypingIndicator(int receiverId, bool isTyping)
    {
        var currentUserId = Context.User?.GetUserId();
        if (!currentUserId.HasValue || currentUserId.Value == receiverId ||
            !await _chatDispatchService.CanSendTypingIndicatorAsync(currentUserId.Value, receiverId, Context.ConnectionAborted))
        {
            return;
        }

        await Clients.Group($"chat_user_{receiverId}")
            .SendAsync("UserTyping", new { userId = currentUserId.Value, isTyping });
    }
}

