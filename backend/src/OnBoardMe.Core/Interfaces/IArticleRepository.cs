using OnBoardMe.Core.Entities;

namespace OnBoardMe.Core.Interfaces;

/// <summary>
/// Repository interface for Article-specific data access operations.
/// </summary>
public interface IArticleRepository : IRepository<Article>
{
    Task<Article?> GetWithDetailsAsync(int id, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Article>> GetByCategoryAsync(string category, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Article>> SearchAsync(string searchTerm, CancellationToken cancellationToken = default);
}

