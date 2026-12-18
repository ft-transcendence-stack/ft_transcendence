using OnBoardMe.Core.Entities;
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
    private IRepository<Category>? _categories;
    private IRepository<Tag>? _tags;
    private ICommentRepository? _comments;
    private IFriendshipRepository? _friendships;
    private IChatMessageRepository? _chatMessages;
    private INotificationRepository? _notifications;
    private IRepository<FileAttachment>? _fileAttachments;
    private IRepository<ApiKey>? _apiKeys;
    private bool _disposed;

    public UnitOfWork(OnBoardMeDbContext context)
    {
        _context = context;
    }

    public IArticleRepository Articles => _articles ??= new ArticleRepository(_context);
    public IUserRepository Users => _users ??= new UserRepository(_context);
    public IRepository<Category> Categories => _categories ??= new Repository<Category>(_context);
    public IRepository<Tag> Tags => _tags ??= new Repository<Tag>(_context);
    public ICommentRepository Comments => _comments ??= new CommentRepository(_context);
    public IFriendshipRepository Friendships => _friendships ??= new FriendshipRepository(_context);
    public IChatMessageRepository ChatMessages => _chatMessages ??= new ChatMessageRepository(_context);
    public INotificationRepository Notifications => _notifications ??= new NotificationRepository(_context);
    public IRepository<FileAttachment> FileAttachments => _fileAttachments ??= new Repository<FileAttachment>(_context);
    public IRepository<ApiKey> ApiKeys => _apiKeys ??= new Repository<ApiKey>(_context);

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
