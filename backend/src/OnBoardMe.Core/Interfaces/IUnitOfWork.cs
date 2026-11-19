namespace OnBoardMe.Core.Interfaces;

/// <summary>
/// Unit of work interface coordinating repository operations and transaction commits.
/// </summary>
public interface IUnitOfWork : IDisposable
{
    IArticleRepository Articles { get; }
    IUserRepository Users { get; }
    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);
}

