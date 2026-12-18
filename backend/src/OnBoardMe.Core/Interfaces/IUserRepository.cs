using OnBoardMe.Core.Entities;

namespace OnBoardMe.Core.Interfaces;

/// <summary>
/// Repository interface for User-specific data access operations.
/// </summary>
public interface IUserRepository : IRepository<User>
{
    Task<User?> GetByEmailAsync(string email, CancellationToken cancellationToken = default);
    Task<User?> GetByUsernameAsync(string username, CancellationToken cancellationToken = default);
    Task<bool> ExistsByEmailAsync(string email, CancellationToken cancellationToken = default);
    Task<bool> ExistsByUsernameAsync(string username, CancellationToken cancellationToken = default);
    Task<int> CountAsync(CancellationToken cancellationToken = default);
    Task<User?> GetProfileWithDetailsAsync(int id, CancellationToken cancellationToken = default);
    Task<(IReadOnlyList<User> Items, int TotalCount)> SearchUsersAsync(string? query, int page, int pageSize, CancellationToken cancellationToken = default);
}
