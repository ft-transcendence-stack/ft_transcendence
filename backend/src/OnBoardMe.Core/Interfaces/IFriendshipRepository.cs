using OnBoardMe.Core.Entities;

namespace OnBoardMe.Core.Interfaces;

/// <summary>
/// Repository interface for Friendship data access operations.
/// </summary>
public interface IFriendshipRepository : IRepository<Friendship>
{
    Task<IReadOnlyList<Friendship>> GetFriendsAsync(int userId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Friendship>> GetIncomingRequestsAsync(int userId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<Friendship>> GetOutgoingRequestsAsync(int userId, CancellationToken cancellationToken = default);
    Task<Friendship?> GetFriendshipBetweenAsync(int userAId, int userBId, CancellationToken cancellationToken = default);
    Task<Friendship?> GetByIdWithUsersAsync(int id, CancellationToken cancellationToken = default);
}

