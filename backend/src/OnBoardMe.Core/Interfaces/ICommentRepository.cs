using OnBoardMe.Core.Entities;

namespace OnBoardMe.Core.Interfaces;

/// <summary>
/// Repository interface for Comment-specific data access operations.
/// </summary>
public interface ICommentRepository : IRepository<Comment>
{
    Task<IReadOnlyList<Comment>> GetByArticleIdAsync(int articleId, CancellationToken cancellationToken = default);
    Task<Comment?> GetWithAuthorAsync(int id, CancellationToken cancellationToken = default);
}

