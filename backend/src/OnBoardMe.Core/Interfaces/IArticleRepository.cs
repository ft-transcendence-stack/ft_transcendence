using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;

namespace OnBoardMe.Core.Interfaces;

/// <summary>
/// Repository interface for Article-specific data access operations.
/// </summary>
public interface IArticleRepository : IRepository<Article>
{
    Task<Article?> GetWithDetailsAsync(int id, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Article>> GetAllWithDetailsAsync(ArticleStatus? status = null, int? categoryId = null, string? category = null, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Article>> GetByCategoryAsync(string category, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Article>> SearchAsync(string searchTerm, CancellationToken cancellationToken = default);
    Task<(IReadOnlyList<Article> Items, int TotalCount)> SearchAdvancedAsync(
        string? searchTerm,
        string? category,
        int? categoryId,
        string? tag,
        string? sortBy,
        int page,
        int pageSize,
        ArticleStatus? status = ArticleStatus.Published,
        CancellationToken cancellationToken = default,
        string? sortOrder = null
    );
    Task IncrementViewCountAsync(int articleId, CancellationToken cancellationToken = default);
}
