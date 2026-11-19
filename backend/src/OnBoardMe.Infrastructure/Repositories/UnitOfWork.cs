using OnBoardMe.Core.Interfaces;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Infrastructure.Repositories;

/// <summary>
/// EF Core Unit of Work implementation ensuring atomic commits across repositories.
/// </summary>
public class UnitOfWork : IUnitOfWork
{
    private readonly OnBoardMeDbContext _context;
    private IArticleRepository? _articles;
    private IUserRepository? _users;
    private bool _disposed;

    public UnitOfWork(OnBoardMeDbContext context)
    {
        _context = context;
    }

    public IArticleRepository Articles => _articles ??= new ArticleRepository(_context);
    public IUserRepository Users => _users ??= new UserRepository(_context);

    public async Task<int> SaveChangesAsync(CancellationToken cancellationToken = default)
    {
        return await _context.SaveChangesAsync(cancellationToken);
    }

    public void Dispose()
    {
        Dispose(true);
        GC.SuppressFinalize(this);
    }

    protected virtual void Dispose(bool disposing)
    {
        if (!_disposed)
        {
            if (disposing)
            {
                _context.Dispose();
            }
            _disposed = true;
        }
    }
}

