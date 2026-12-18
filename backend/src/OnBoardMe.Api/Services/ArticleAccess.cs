using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;

namespace OnBoardMe.Api.Services;

public static class ArticleAccess
{
    public static bool CanRead(Article article, int? userId, bool isAdmin) =>
        article.Status == ArticleStatus.Published || isAdmin || article.AuthorId == userId;

    public static bool CanEdit(Article article, int? userId, bool isAdmin) =>
        isAdmin || (article.Status == ArticleStatus.Draft && article.AuthorId == userId);
}
