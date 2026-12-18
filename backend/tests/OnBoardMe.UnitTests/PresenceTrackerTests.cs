using OnBoardMe.Api.Services;

namespace OnBoardMe.UnitTests;

public class PresenceTrackerTests
{
    [Fact]
    public void UserRemainsOnlineUntilTheirLastConnectionCloses()
    {
        var tracker = new PresenceTracker();

        Assert.True(tracker.UserConnected(42, "chat"));
        Assert.False(tracker.UserConnected(42, "notifications"));
        Assert.False(tracker.UserDisconnected(42, "unknown"));
        Assert.False(tracker.UserDisconnected(42, "chat"));
        Assert.True(tracker.IsUserOnline(42));
        Assert.True(tracker.UserDisconnected(42, "notifications"));
        Assert.False(tracker.IsUserOnline(42));
        Assert.Empty(tracker.GetOnlineUserIds());
    }

    [Fact]
    public async Task TransitionsForTheSameUserDoNotOverlap()
    {
        var tracker = new PresenceTracker();
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var secondStarted = false;
        var first = tracker.RunTransitionAsync(42, async () =>
        {
            started.SetResult();
            await release.Task;
        });

        await started.Task;
        var second = tracker.RunTransitionAsync(42, () =>
        {
            secondStarted = true;
            return Task.CompletedTask;
        });

        try
        {
            Assert.False(secondStarted);
        }
        finally
        {
            release.SetResult();
            await Task.WhenAll(first, second);
        }

        Assert.True(secondStarted);
    }
}
