using Microsoft.EntityFrameworkCore;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;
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
            .Include(a => a.CategoryEntity)
            .Include(a => a.ArticleTags)
                .ThenInclude(at => at.Tag)
            .Include(a => a.Comments)
                .ThenInclude(c => c.Author)
            .FirstOrDefaultAsync(a => a.Id == id, cancellationToken);
    }

    public async Task<IReadOnlyList<Article>> GetAllWithDetailsAsync(
        ArticleStatus? status = null, 
        int? categoryId = null, 
        string? category = null, 
        CancellationToken cancellationToken = default)
    {
        var query = _dbSet
            .AsNoTracking()
            .Include(a => a.Author)
            .Include(a => a.CategoryEntity)
            .Include(a => a.ArticleTags)
                .ThenInclude(at => at.Tag)
            .Include(a => a.Comments)
            .AsQueryable();

        if (status.HasValue)
        {
            query = query.Where(a => a.Status == status.Value);
        }

        if (categoryId.HasValue)
        {
            query = query.Where(a => a.CategoryId == categoryId.Value);
        }
        else if (!string.IsNullOrWhiteSpace(category))
        {
            var cat = category.ToLower();
            query = query.Where(a => a.Category.ToLower() == cat);
        }

        return await query
            .OrderByDescending(a => a.CreatedAtUtc)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<Article>> GetByCategoryAsync(string category, CancellationToken cancellationToken = default)
    {
        return await GetAllWithDetailsAsync(ArticleStatus.Published, category: category, cancellationToken: cancellationToken);
    }

    public async Task<IReadOnlyList<Article>> SearchAsync(string searchTerm, CancellationToken cancellationToken = default)
    {
        var term = searchTerm.ToLower();
        return await _dbSet
            .AsNoTracking()
            .Include(a => a.Author)
            .Include(a => a.CategoryEntity)
            .Include(a => a.ArticleTags)
                .ThenInclude(at => at.Tag)
            .Include(a => a.Comments)
            .Where(a => a.Status == ArticleStatus.Published &&
                       (a.Title.ToLower().Contains(term) || a.Content.ToLower().Contains(term) || a.Category.ToLower().Contains(term)))
            .OrderByDescending(a => a.CreatedAtUtc)
            .ToListAsync(cancellationToken);
    }

    public async Task<(IReadOnlyList<Article> Items, int TotalCount)> SearchAdvancedAsync(
        string? searchTerm,
        string? category,
        int? categoryId,
        string? tag,
        string? sortBy,
        int page,
        int pageSize,
        ArticleStatus? status = ArticleStatus.Published,
        CancellationToken cancellationToken = default)
    {
        var query = _dbSet.AsNoTracking().AsQueryable();

        if (status.HasValue)
        {
            query = query.Where(a => a.Status == status.Value);
        }

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var term = searchTerm.Trim().ToLower();
            query = query.Where(a => a.Title.ToLower().Contains(term) ||
                                     a.Content.ToLower().Contains(term) ||
                                     a.Category.ToLower().Contains(term));
        }

        if (categoryId.HasValue)
        {
            query = query.Where(a => a.CategoryId == categoryId.Value);
        }
        else if (!string.IsNullOrWhiteSpace(category))
        {
            var cat = category.Trim().ToLower();
            query = query.Where(a => a.Category.ToLower() == cat);
        }

        if (!string.IsNullOrWhiteSpace(tag))
        {
            var t = tag.Trim().ToLower();
            query = query.Where(a => a.ArticleTags.Any(at => at.Tag != null && (at.Tag.Name.ToLower() == t || at.Tag.Slug.ToLower() == t)));
        }

        var totalCount = await query.CountAsync(cancellationToken);

        // Sorting
        query = (sortBy?.Trim().ToLower()) switch
        {
            "oldest" => query.OrderBy(a => a.CreatedAtUtc),
            "views" => query.OrderByDescending(a => a.ViewCount).ThenByDescending(a => a.CreatedAtUtc),
            "title" => query.OrderBy(a => a.Title),
            _ => query.OrderByDescending(a => a.CreatedAtUtc)
        };

        // Pagination
        var safePage = page > 0 ? page : 1;
        var safePageSize = pageSize > 0 ? (pageSize > 50 ? 50 : pageSize) : 10;

        var items = await query
            .Skip((safePage - 1) * safePageSize)
            .Take(safePageSize)
            .Include(a => a.Author)
            .Include(a => a.CategoryEntity)
            .Include(a => a.ArticleTags)
                .ThenInclude(at => at.Tag)
            .Include(a => a.Comments)
            .ToListAsync(cancellationToken);

        return (items, totalCount);
    }

    public async Task IncrementViewCountAsync(int articleId, CancellationToken cancellationToken = default)
    {
        var article = await _dbSet.FindAsync([articleId], cancellationToken);
        if (article != null)
        {
            article.ViewCount++;
            await _context.SaveChangesAsync(cancellationToken);
        }
    }
}
