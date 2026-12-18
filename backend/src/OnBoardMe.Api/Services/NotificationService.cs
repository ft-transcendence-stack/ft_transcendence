using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using OnBoardMe.Api.Hubs;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Api.Services;

/// <summary>Delivers committed inbox rows to the recipient's active connections.</summary>
public sealed class NotificationService(
    IServiceScopeFactory scopeFactory,
    IHubContext<NotificationHub> hub,
    ILogger<NotificationService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await DeliverPendingAsync(stoppingToken);
            }
            catch (Exception exception) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning(exception, "Pending notifications could not be delivered and will be retried.");
            }
        }
    }

    private async Task DeliverPendingAsync(CancellationToken cancellationToken)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var database = scope.ServiceProvider.GetRequiredService<OnBoardMeDbContext>();
        var pending = await database.Notifications.AsNoTracking()
            .Where(notification => notification.PendingDelivery)
            .OrderBy(notification => notification.Id)
            .Take(250)
            .ToListAsync(cancellationToken);
        if (pending.Count == 0)
        {
            return;
        }

        foreach (var notification in pending)
        {
            await hub.Clients.Group($"user_{notification.UserId}")
                .SendAsync("NotificationReceived", MapToDto(notification), cancellationToken);
        }

        var delivered = pending.Select(notification => notification.Id).ToArray();
        await database.Notifications.Where(notification => delivered.Contains(notification.Id))
            .ExecuteUpdateAsync(setters => setters.SetProperty(notification => notification.PendingDelivery, false), cancellationToken);
    }

    public static NotificationDto MapToDto(Notification notification) =>
        new(notification.Id, notification.UserId, notification.Title, notification.Message, notification.Type,
            notification.IsRead, notification.CreatedAtUtc, notification.ReadAtUtc,
            notification.RelatedEntityType, notification.RelatedEntityId);
}
