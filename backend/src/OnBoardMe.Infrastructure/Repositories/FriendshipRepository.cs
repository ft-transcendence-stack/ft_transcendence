using Microsoft.EntityFrameworkCore;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;
using OnBoardMe.Core.Interfaces;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Infrastructure.Repositories;

/// <summary>
/// EF Core implementation of Friendship-specific repository operations.
/// </summary>
public class FriendshipRepository : Repository<Friendship>, IFriendshipRepository
{
    public FriendshipRepository(OnBoardMeDbContext context) : base(context)
    {
    }

    public async Task<IReadOnlyList<Friendship>> GetFriendsAsync(int userId, CancellationToken cancellationToken = default)
    {
        return await _dbSet
            .AsNoTracking()
            .Include(f => f.Requester)
            .Include(f => f.Addressee)
            .Where(f => f.Status == FriendshipStatus.Accepted &&
                       (f.RequesterId == userId || f.AddresseeId == userId))
            .OrderByDescending(f => f.UpdatedAtUtc ?? f.CreatedAtUtc)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<Friendship>> GetIncomingRequestsAsync(int userId, CancellationToken cancellationToken = default)
    {
        return await _dbSet
            .AsNoTracking()
            .Include(f => f.Requester)
            .Include(f => f.Addressee)
            .Where(f => f.AddresseeId == userId && f.Status == FriendshipStatus.Pending)
            .OrderByDescending(f => f.CreatedAtUtc)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<Friendship>> GetOutgoingRequestsAsync(int userId, CancellationToken cancellationToken = default)
    {
        return await _dbSet
            .AsNoTracking()
            .Include(f => f.Requester)
            .Include(f => f.Addressee)
            .Where(f => f.RequesterId == userId && f.Status == FriendshipStatus.Pending)
            .OrderByDescending(f => f.CreatedAtUtc)
            .ToListAsync(cancellationToken);
    }

    public async Task<Friendship?> GetFriendshipBetweenAsync(int userAId, int userBId, CancellationToken cancellationToken = default)
    {
        var firstUserId = Math.Min(userAId, userBId);
        var secondUserId = Math.Max(userAId, userBId);
        return await _dbSet
            .Include(f => f.Requester)
            .Include(f => f.Addressee)
            .FirstOrDefaultAsync(f =>
                EF.Property<int>(f, "FirstUserId") == firstUserId &&
                EF.Property<int>(f, "SecondUserId") == secondUserId,
                cancellationToken);
    }

    public async Task<Friendship?> GetByIdWithUsersAsync(int id, CancellationToken cancellationToken = default)
    {
        return await _dbSet
            .Include(f => f.Requester)
            .Include(f => f.Addressee)
            .FirstOrDefaultAsync(f => f.Id == id, cancellationToken);
    }
}

