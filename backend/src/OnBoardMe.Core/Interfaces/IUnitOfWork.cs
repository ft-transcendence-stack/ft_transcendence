using OnBoardMe.Core.Entities;

namespace OnBoardMe.Core.Interfaces;

/// <summary>
/// Unit of work interface coordinating repository operations and transaction commits.
/// </summary>
public interface IUnitOfWork : IDisposable
{
    IArticleRepository Articles { get; }
    IUserRepository Users { get; }
    IRepository<Category> Categories { get; }
    IRepository<Tag> Tags { get; }
    ICommentRepository Comments { get; }
    IFriendshipRepository Friendships { get; }
    IChatMessageRepository ChatMessages { get; }
    INotificationRepository Notifications { get; }
    IRepository<FileAttachment> FileAttachments { get; }
    IRepository<ApiKey> ApiKeys { get; }

    Task<int> SaveChangesAsync(CancellationToken cancellationToken = default);
}
