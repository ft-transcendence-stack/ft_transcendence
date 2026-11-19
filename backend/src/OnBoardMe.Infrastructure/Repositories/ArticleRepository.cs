using Microsoft.EntityFrameworkCore;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Interfaces;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Infrastructure.Repositories;

/// <summary>
/// EF Core implementation of Article-specific repository operations.
/// </summary>
public class ArticleRepository : Repository<Article>, IArticleRepository
{
    public ArticleRepository(OnBoardMeDbContext context) : base(context)
    {
    }

    public async Task<Article?> GetWithDetailsAsync(int id, CancellationToken cancellationToken = default)
    {
        return await _dbSet
            .Include(a => a.Author)
            .Include(a => a.Comments)
                .ThenInclude(c => c.Author)
            .FirstOrDefaultAsync(a => a.Id == id, cancellationToken);
    }

    public async Task<IReadOnlyList<Article>> GetByCategoryAsync(string category, CancellationToken cancellationToken = default)
    {
        return await _dbSet
            .AsNoTracking()
            .Include(a => a.Author)
            .Where(a => a.Category.ToLower() == category.ToLower())
            .OrderByDescending(a => a.CreatedAtUtc)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<Article>> SearchAsync(string searchTerm, CancellationToken cancellationToken = default)
    {
        var term = searchTerm.ToLower();
        return await _dbSet
            .AsNoTracking()
            .Include(a => a.Author)
            .Where(a => a.Title.ToLower().Contains(term) || a.Content.ToLower().Contains(term))
            .OrderByDescending(a => a.CreatedAtUtc)
            .ToListAsync(cancellationToken);
    }
}

