namespace OnBoardMe.Core.Interfaces;

/// <summary>
/// Thread-safe in-memory tracker mapping authenticated user IDs to active SignalR connection IDs.
/// </summary>
public interface IPresenceTracker
{
    /// <summary>Serializes state transitions and their side effects for one user.</summary>
    Task RunTransitionAsync(int userId, Func<Task> transition);

    /// <summary>
    /// Registers a SignalR connection for a user. Returns true if this is the user's first active connection.
    /// </summary>
    bool UserConnected(int userId, string connectionId);

    /// <summary>
    /// Removes a SignalR connection for a user. Returns true if the user now has zero active connections.
    /// </summary>
    bool UserDisconnected(int userId, string connectionId);

    /// <summary>
    /// Checks whether a user currently has at least one active SignalR connection.
    /// </summary>
    bool IsUserOnline(int userId);

    /// <summary>
    /// Returns all user IDs that currently have at least one active SignalR connection.
    /// </summary>
    IReadOnlyCollection<int> GetOnlineUserIds();
}

