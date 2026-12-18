using System.Collections.Concurrent;
using OnBoardMe.Core.Interfaces;

namespace OnBoardMe.Api.Services;

/// <summary>
/// Thread-safe in-memory tracker mapping user IDs to active SignalR connection IDs across hubs.
/// </summary>
public class PresenceTracker : IPresenceTracker
{
    private readonly ConcurrentDictionary<int, HashSet<string>> _onlineUsers = new();

    public bool UserConnected(int userId, string connectionId)
    {
        var connections = _onlineUsers.GetOrAdd(userId, _ => new HashSet<string>());
        lock (connections)
        {
            var wasEmpty = connections.Count == 0;
            connections.Add(connectionId);
            return wasEmpty;
        }
    }

    public bool UserDisconnected(int userId, string connectionId)
    {
        if (!_onlineUsers.TryGetValue(userId, out var connections))
        {
            return false;
        }

        lock (connections)
        {
            connections.Remove(connectionId);
            if (connections.Count > 0)
            {
                return false;
            }

            _onlineUsers.TryRemove(new KeyValuePair<int, HashSet<string>>(userId, connections));
            return true;
        }
    }

    public bool IsUserOnline(int userId)
    {
        return _onlineUsers.TryGetValue(userId, out var connections) && connections.Count > 0;
    }

    public IReadOnlyCollection<int> GetOnlineUserIds()
    {
        return _onlineUsers
            .Where(kvp => kvp.Value.Count > 0)
            .Select(kvp => kvp.Key)
            .ToList();
    }
}

