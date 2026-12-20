using System.Threading.RateLimiting;
using Microsoft.AspNetCore.SignalR;
using OnBoardMe.Api.Hubs;
using OnBoardMe.Core.Common;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;
using OnBoardMe.Core.Interfaces;

namespace OnBoardMe.Api.Services;

/// <summary>
/// Result wrapper for direct message dispatch operations.
/// </summary>
public record ChatSendResult(
    bool Succeeded,
    int StatusCode,
    string? ErrorMessage,
    ChatMessageDto? Message
);

/// <summary>
/// Shared service handling chat message validation, persistence, read receipts, and SignalR broadcasting.
/// </summary>
public class ChatDispatchService
{
    private readonly IUnitOfWork _unitOfWork;
    private readonly IHubContext<ChatHub> _chatHub;
    private readonly IHubContext<NotificationHub> _notificationHub;
    private readonly ILogger<ChatDispatchService> _logger;
    private readonly PartitionedRateLimiter<int> _sendLimiter;

    public ChatDispatchService(
        IUnitOfWork unitOfWork,
        IHubContext<ChatHub> chatHub,
        IHubContext<NotificationHub> notificationHub,
        ILogger<ChatDispatchService> logger,
        PartitionedRateLimiter<int> sendLimiter)
    {
        _unitOfWork = unitOfWork;
        _chatHub = chatHub;
        _notificationHub = notificationHub;
        _logger = logger;
        _sendLimiter = sendLimiter;
    }

    public async Task<ChatSendResult> SendMessageAsync(
        int senderId,
        int receiverId,
        string content,
        CancellationToken cancellationToken = default)
    {
        if (senderId == receiverId)
        {
            return new ChatSendResult(false, StatusCodes.Status400BadRequest, "You cannot send a chat message to yourself.", null);
        }

        var trimmedContent = content?.Trim() ?? string.Empty;
        if (trimmedContent.Length == 0 || trimmedContent.Length > 4000)
        {
            return new ChatSendResult(false, StatusCodes.Status400BadRequest, "Message content must be between 1 and 4000 characters.", null);
        }

        if (InputText.ContainsNull(trimmedContent))
        {
            return new ChatSendResult(false, StatusCodes.Status400BadRequest, "Message content contains invalid characters.", null);
        }

        using var permit = _sendLimiter.AttemptAcquire(senderId);
        if (!permit.IsAcquired)
        {
            return new ChatSendResult(false, StatusCodes.Status429TooManyRequests, "Message limit reached. Try again in a minute.", null);
        }

        var receiver = await _unitOfWork.Users.GetByIdAsync(receiverId, cancellationToken);
        if (receiver is null)
        {
            return new ChatSendResult(false, StatusCodes.Status404NotFound, $"Recipient user with ID {receiverId} not found.", null);
        }

        var friendship = await _unitOfWork.Friendships.GetFriendshipBetweenAsync(senderId, receiverId, cancellationToken);
        if (friendship is { Status: FriendshipStatus.Blocked })
        {
            return new ChatSendResult(false, StatusCodes.Status403Forbidden, "You cannot send messages to this user.", null);
        }

        var message = new ChatMessage
        {
            SenderId = senderId,
            ReceiverId = receiverId,
            Content = trimmedContent,
            IsRead = false,
            CreatedAtUtc = DateTime.UtcNow
        };

        await _unitOfWork.ChatMessages.AddAsync(message, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var persisted = await _unitOfWork.ChatMessages.GetByIdWithUsersAsync(message.Id, cancellationToken);
        var dto = MapToDto(persisted ?? message);

        // Broadcast to both receiver and sender groups so all active tabs sync instantly
        await _chatHub.Clients.Groups([$"chat_user_{receiverId}", $"chat_user_{senderId}"])
            .SendAsync("ReceiveMessage", dto, cancellationToken);

        // Notify receiver via NotificationHub for global unread badge updates
        await _notificationHub.Clients.Group($"user_{receiverId}")
            .SendAsync("NewChatMessage", dto, cancellationToken);

        _logger.LogInformation("Chat message {MessageId} sent from {SenderId} to {ReceiverId}", message.Id, senderId, receiverId);

        return new ChatSendResult(true, StatusCodes.Status201Created, null, dto);
    }

    public async Task<bool> CanSendTypingIndicatorAsync(int senderId, int receiverId, CancellationToken cancellationToken)
    {
        var friendship = await _unitOfWork.Friendships.GetFriendshipBetweenAsync(senderId, receiverId, cancellationToken);
        return friendship?.Status != FriendshipStatus.Blocked;
    }

    public async Task<int> MarkConversationAsReadAsync(
        int currentUserId,
        int partnerId,
        CancellationToken cancellationToken = default)
    {
        var updatedCount = await _unitOfWork.ChatMessages.MarkConversationAsReadAsync(currentUserId, partnerId, cancellationToken);
        if (updatedCount > 0)
        {
            await _chatHub.Clients.Group($"chat_user_{partnerId}")
                .SendAsync("MessagesRead", new
                {
                    readerId = currentUserId,
                    partnerId,
                    count = updatedCount,
                    readAtUtc = DateTime.UtcNow
                }, cancellationToken);
        }

        return updatedCount;
    }

    public static ChatMessageDto MapToDto(ChatMessage m)
    {
        return new ChatMessageDto(
            m.Id,
            m.SenderId,
            m.Sender?.Username ?? string.Empty,
            m.Sender?.AvatarUrl,
            m.ReceiverId,
            m.Receiver?.Username ?? string.Empty,
            m.Receiver?.AvatarUrl,
            m.Content,
            m.IsRead,
            m.CreatedAtUtc,
            m.ReadAtUtc
        );
    }
}

