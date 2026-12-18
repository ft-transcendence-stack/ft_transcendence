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
            var cat = category.Trim().ToLowerInvariant();
            query = query.Where(a => (a.CategoryEntity != null ? a.CategoryEntity.Name : a.Category).ToLower() == cat);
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
        CancellationToken cancellationToken = default,
        string? sortOrder = null)
    {
        var query = _dbSet.AsNoTracking().AsQueryable();

        if (status.HasValue)
        {
            query = query.Where(a => a.Status == status.Value);
        }

        if (!string.IsNullOrWhiteSpace(searchTerm))
        {
            var term = searchTerm.Trim().ToLowerInvariant();
            query = query.Where(a => a.Title.ToLower().Contains(term) ||
                                     a.Content.ToLower().Contains(term) ||
                                     (a.Author != null && a.Author.Username.ToLower().Contains(term)) ||
                                     a.ArticleTags.Any(link => link.Tag != null && link.Tag.Name.ToLower().Contains(term)) ||
                                     (a.CategoryEntity != null ? a.CategoryEntity.Name : a.Category).ToLower().Contains(term));
        }

        if (categoryId.HasValue)
        {
            query = query.Where(a => a.CategoryId == categoryId.Value);
        }
        else if (!string.IsNullOrWhiteSpace(category))
        {
            var cat = category.Trim().ToLowerInvariant();
            query = query.Where(a => (a.CategoryEntity != null ? a.CategoryEntity.Name : a.Category).ToLower() == cat);
        }

        if (!string.IsNullOrWhiteSpace(tag))
        {
            var t = tag.Trim().ToLowerInvariant();
            query = query.Where(a => a.ArticleTags.Any(at => at.Tag != null && (at.Tag.Name.ToLower() == t || at.Tag.Slug.ToLower() == t)));
        }

        var totalCount = await query.CountAsync(cancellationToken);

        // Sorting
        var ascending = string.Equals(sortOrder, "asc", StringComparison.OrdinalIgnoreCase);
        var descending = string.Equals(sortOrder, "desc", StringComparison.OrdinalIgnoreCase);
        var orderedQuery = sortBy?.Trim().ToLowerInvariant() switch
        {
            "oldest" => query.OrderBy(a => a.CreatedAtUtc),
            "views" => query.OrderByDescending(a => a.ViewCount).ThenByDescending(a => a.CreatedAtUtc),
            "title" when descending => query.OrderByDescending(a => a.Title),
            "title" => query.OrderBy(a => a.Title),
            "updatedat" when ascending => query.OrderBy(a => a.UpdatedAtUtc ?? a.CreatedAtUtc),
            "updatedat" => query.OrderByDescending(a => a.UpdatedAtUtc ?? a.CreatedAtUtc),
            "commentcount" when ascending => query.OrderBy(a => a.Comments.Count),
            "commentcount" => query.OrderByDescending(a => a.Comments.Count),
            _ => query.OrderByDescending(a => a.CreatedAtUtc)
        };

        // Pagination
        var safePage = page > 0 ? page : 1;
        var safePageSize = pageSize > 0 ? (pageSize > 50 ? 50 : pageSize) : 10;

        var offset = ((long)safePage - 1) * safePageSize;
        if (offset >= totalCount)
        {
            return ([], totalCount);
        }

        var items = await orderedQuery
            .ThenBy(a => a.Id)
            .Skip((int)offset)
            .Take(safePageSize)
            .AsSplitQuery()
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
        await _dbSet.Where(article => article.Id == articleId)
            .ExecuteUpdateAsync(setters => setters.SetProperty(article => article.ViewCount, article => article.ViewCount + 1),
                cancellationToken);
    }
}
