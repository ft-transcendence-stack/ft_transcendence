using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using OnBoardMe.Api.Hubs;
using OnBoardMe.Core.Enums;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Api.Services;

public sealed class ArticleCommentEvents(OnBoardMeDbContext database, IHubContext<NotificationHub> hub)
{
    public static string ArticleRoom(int articleId) => $"article_{articleId}";

    public static string ViewerRoom(int articleId, int userId) => $"article_{articleId}_viewer_{userId}";

    public async Task SendAsync(int articleId, string eventName, object payload, CancellationToken cancellationToken)
    {
        var article = await database.Articles.Where(article => article.Id == articleId)
            .Select(article => new { article.Status, article.AuthorId })
            .SingleOrDefaultAsync(cancellationToken);
        if (article is null)
        {
            return;
        }

        if (article.Status == ArticleStatus.Published)
        {
            await hub.Clients.Group(ArticleRoom(articleId)).SendAsync(eventName, payload, cancellationToken);
            return;
        }

        // A room joined while an article was public can outlive its publication status.
        // Send restricted events only to current admins and the author viewing the room.
        var viewerIds = await database.Users.Where(user => user.Id == article.AuthorId || user.Role == UserRole.Admin)
            .Select(user => user.Id)
            .ToListAsync(cancellationToken);
        var viewerRooms = viewerIds.Select(userId => ViewerRoom(articleId, userId)).ToList();
        await hub.Clients.Groups(viewerRooms).SendAsync(eventName, payload, cancellationToken);
    }
}
