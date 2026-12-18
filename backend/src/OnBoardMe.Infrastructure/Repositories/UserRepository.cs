using Microsoft.EntityFrameworkCore;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;
using OnBoardMe.Core.Interfaces;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Infrastructure.Repositories;

/// <summary>
/// EF Core implementation of User-specific repository operations.
/// </summary>
public class UserRepository : Repository<User>, IUserRepository
{
    public UserRepository(OnBoardMeDbContext context) : base(context)
    {
    }

    public async Task<User?> GetByEmailAsync(string email, CancellationToken cancellationToken = default)
    {
        return await _dbSet
            .FirstOrDefaultAsync(u => u.Email.ToLower() == email.ToLower(), cancellationToken);
    }

    public async Task<User?> GetByUsernameAsync(string username, CancellationToken cancellationToken = default)
    {
        return await _dbSet
            .FirstOrDefaultAsync(u => u.Username.ToLower() == username.ToLower(), cancellationToken);
    }

    public async Task<bool> ExistsByEmailAsync(string email, CancellationToken cancellationToken = default)
    {
        return await _dbSet
            .AnyAsync(u => u.Email.ToLower() == email.ToLower(), cancellationToken);
    }

    public async Task<bool> ExistsByUsernameAsync(string username, CancellationToken cancellationToken = default)
    {
        return await _dbSet
            .AnyAsync(u => u.Username.ToLower() == username.ToLower(), cancellationToken);
    }

    public async Task<int> CountAsync(CancellationToken cancellationToken = default)
    {
        return await _dbSet.CountAsync(cancellationToken);
    }

    public async Task<User?> GetProfileWithDetailsAsync(int id, CancellationToken cancellationToken = default)
    {
        return await _dbSet
            .AsNoTracking()
            .Include(u => u.Articles.Where(a => a.Status == ArticleStatus.Published))
            .FirstOrDefaultAsync(u => u.Id == id, cancellationToken);
    }

    public async Task<(IReadOnlyList<User> Items, int TotalCount)> SearchUsersAsync(
        string? query,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default)
    {
        var usersQuery = _dbSet.AsNoTracking().AsQueryable();

        if (!string.IsNullOrWhiteSpace(query))
        {
            var term = query.Trim().ToLower();
            usersQuery = usersQuery.Where(u => u.Username.ToLower().Contains(term));
        }

        var totalCount = await usersQuery.CountAsync(cancellationToken);

        var safePage = page > 0 ? page : 1;
        var safePageSize = pageSize > 0 ? (pageSize > 50 ? 50 : pageSize) : 10;
        var offset = ((long)safePage - 1) * safePageSize;
        if (offset >= totalCount)
        {
            return ([], totalCount);
        }

        var items = await usersQuery
            .OrderByDescending(u => u.IsOnline)
            .ThenBy(u => u.Username)
            .ThenBy(u => u.Id)
            .Skip((int)offset)
            .Take(safePageSize)
            .ToListAsync(cancellationToken);

        return (items, totalCount);
    }
}
