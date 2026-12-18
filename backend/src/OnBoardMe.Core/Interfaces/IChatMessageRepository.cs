using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;

namespace OnBoardMe.Core.Interfaces;

/// <summary>
/// Repository interface for direct chat message persistence and conversation queries.
/// </summary>
public interface IChatMessageRepository : IRepository<ChatMessage>
{
    Task<(IReadOnlyList<ChatMessage> Items, int TotalCount)> GetConversationAsync(
        int userAId,
        int userBId,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default
    );

    Task<IReadOnlyList<ConversationSummaryDto>> GetUserConversationsAsync(
        int userId,
        CancellationToken cancellationToken = default
    );

    Task<int> MarkConversationAsReadAsync(
        int currentUserId,
        int partnerUserId,
        CancellationToken cancellationToken = default
    );

    Task<int> GetUnreadCountAsync(int userId, CancellationToken cancellationToken = default);
    Task<ChatMessage?> GetByIdWithUsersAsync(int id, CancellationToken cancellationToken = default);
}

