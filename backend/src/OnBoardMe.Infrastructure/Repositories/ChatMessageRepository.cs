using Microsoft.EntityFrameworkCore;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Interfaces;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Infrastructure.Repositories;

/// <summary>
/// EF Core implementation of direct chat message persistence and conversation queries.
/// </summary>
public class ChatMessageRepository : Repository<ChatMessage>, IChatMessageRepository
{
    public ChatMessageRepository(OnBoardMeDbContext context) : base(context)
    {
    }

    public async Task<(IReadOnlyList<ChatMessage> Items, int TotalCount)> GetConversationAsync(
        int userAId,
        int userBId,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default)
    {
        var query = _dbSet
            .AsNoTracking()
            .Where(m =>
                (m.SenderId == userAId && m.ReceiverId == userBId) ||
                (m.SenderId == userBId && m.ReceiverId == userAId));

        var totalCount = await query.CountAsync(cancellationToken);

        var safePage = page > 0 ? page : 1;
        var safePageSize = pageSize > 0 ? (pageSize > 100 ? 100 : pageSize) : 30;
        var offset = ((long)safePage - 1) * safePageSize;
        if (offset >= totalCount)
        {
            return ([], totalCount);
        }

        // Fetch newest page first, then order chronologically for chat display
        var pageItems = await query
            .OrderByDescending(m => m.CreatedAtUtc)
            .ThenByDescending(m => m.Id)
            .Skip((int)offset)
            .Take(safePageSize)
            .Include(m => m.Sender)
            .Include(m => m.Receiver)
            .ToListAsync(cancellationToken);

        pageItems.Reverse();
        return (pageItems, totalCount);
    }

    public async Task<IReadOnlyList<ConversationSummaryDto>> GetUserConversationsAsync(
        int userId,
        CancellationToken cancellationToken = default)
    {
        var messages = await _dbSet
            .AsNoTracking()
            .Where(m => m.SenderId == userId || m.ReceiverId == userId)
            .OrderByDescending(m => m.CreatedAtUtc)
            .ThenByDescending(m => m.Id)
            .Select(m => new
            {
                m.SenderId,
                m.ReceiverId,
                m.Content,
                m.IsRead,
                m.CreatedAtUtc,
                PartnerId = m.SenderId == userId ? m.ReceiverId : m.SenderId,
                PartnerUsername = m.SenderId == userId ? m.Receiver!.Username : m.Sender!.Username,
                PartnerAvatarUrl = m.SenderId == userId ? m.Receiver!.AvatarUrl : m.Sender!.AvatarUrl,
                PartnerIsOnline = m.SenderId == userId ? m.Receiver!.IsOnline : m.Sender!.IsOnline
            })
            .ToListAsync(cancellationToken);

        var summaries = messages
            .GroupBy(m => m.PartnerId)
            .Select(g =>
            {
                var latest = g.First();
                var unreadCount = g.Count(m => m.ReceiverId == userId && !m.IsRead);

                return new ConversationSummaryDto(
                    latest.PartnerId,
                    latest.PartnerUsername,
                    latest.PartnerAvatarUrl,
                    latest.PartnerIsOnline,
                    latest.Content,
                    latest.CreatedAtUtc,
                    latest.SenderId,
                    unreadCount
                );
            })
            .OrderByDescending(c => c.LastMessageAtUtc)
            .ToList();

        return summaries;
    }

    public async Task<int> MarkConversationAsReadAsync(
        int currentUserId,
        int partnerUserId,
        CancellationToken cancellationToken = default)
    {
        var now = DateTime.UtcNow;
        return await _dbSet.Where(message => message.SenderId == partnerUserId &&
                message.ReceiverId == currentUserId && !message.IsRead)
            .ExecuteUpdateAsync(setters => setters.SetProperty(message => message.IsRead, true)
                .SetProperty(message => message.ReadAtUtc, now)
                .SetProperty(message => message.UpdatedAtUtc, now), cancellationToken);
    }

    public async Task<int> GetUnreadCountAsync(int userId, CancellationToken cancellationToken = default)
    {
        return await _dbSet
            .AsNoTracking()
            .CountAsync(m => m.ReceiverId == userId && !m.IsRead, cancellationToken);
    }

    public async Task<ChatMessage?> GetByIdWithUsersAsync(int id, CancellationToken cancellationToken = default)
    {
        return await _dbSet
            .AsNoTracking()
            .Include(m => m.Sender)
            .Include(m => m.Receiver)
            .FirstOrDefaultAsync(m => m.Id == id, cancellationToken);
    }
}

