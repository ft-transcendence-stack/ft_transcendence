using OnBoardMe.Core.Interfaces;

namespace OnBoardMe.Api.Services;

/// <summary>
/// Thread-safe in-memory tracker mapping user IDs to active SignalR connection IDs across hubs.
/// </summary>
public class PresenceTracker : IPresenceTracker
{
    private readonly Dictionary<int, HashSet<string>> _onlineUsers = new();
    private readonly object _connectionsLock = new();
    private readonly SemaphoreSlim[] _transitionLocks =
        Enumerable.Range(0, 64).Select(_ => new SemaphoreSlim(1, 1)).ToArray();

    public async Task RunTransitionAsync(int userId, Func<Task> transition)
    {
        var gate = _transitionLocks[(uint)userId % _transitionLocks.Length];
        await gate.WaitAsync();
        try
        {
            await transition();
        }
        finally
        {
            gate.Release();
        }
    }

    public bool UserConnected(int userId, string connectionId)
    {
        lock (_connectionsLock)
        {
            if (_onlineUsers.TryGetValue(userId, out var connections))
            {
                connections.Add(connectionId);
                return false;
            }

            _onlineUsers.Add(userId, [connectionId]);
            return true;
        }
    }

    public bool UserDisconnected(int userId, string connectionId)
    {
        lock (_connectionsLock)
        {
            if (!_onlineUsers.TryGetValue(userId, out var connections) ||
                !connections.Remove(connectionId) || connections.Count > 0)
            {
                return false;
            }

            _onlineUsers.Remove(userId);
            return true;
        }
    }

    public bool IsUserOnline(int userId)
    {
        lock (_connectionsLock)
        {
            return _onlineUsers.ContainsKey(userId);
        }
    }

    public IReadOnlyCollection<int> GetOnlineUserIds()
    {
        lock (_connectionsLock)
        {
            return _onlineUsers.Keys.ToArray();
        }
    }
}

