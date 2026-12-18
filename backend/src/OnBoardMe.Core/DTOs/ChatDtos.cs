using System.ComponentModel.DataAnnotations;

namespace OnBoardMe.Core.DTOs;

/// <summary>
/// Data Transfer Object representing a persisted direct chat message.
/// </summary>
public record ChatMessageDto(
    int Id,
    int SenderId,
    string SenderUsername,
    string? SenderAvatarUrl,
    int ReceiverId,
    string ReceiverUsername,
    string? ReceiverAvatarUrl,
    string Content,
    bool IsRead,
    DateTime CreatedAtUtc,
    DateTime? ReadAtUtc
);

/// <summary>
/// Data Transfer Object for sending a direct chat message.
/// </summary>
/// <param name="Content" example="Can you review the onboarding guide?">Message text.</param>
public record SendMessageDto(
    [Required, MinLength(1), MaxLength(4000)]
    string Content
);

/// <summary>Number of unread direct chat messages for the current user.</summary>
public record UnreadChatCountDto(int UnreadCount);

/// <summary>
/// Data Transfer Object summarizing an active 1-on-1 conversation for the chat sidebar.
/// </summary>
public record ConversationSummaryDto(
    int PartnerId,
    string PartnerUsername,
    string? PartnerAvatarUrl,
    bool PartnerIsOnline,
    string LastMessageContent,
    DateTime LastMessageAtUtc,
    int LastMessageSenderId,
    int UnreadCount
);

