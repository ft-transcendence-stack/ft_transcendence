using OnBoardMe.Api.Services;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;

namespace OnBoardMe.UnitTests;

public class ArticleAccessTests
{
    [Theory]
    [InlineData(ArticleStatus.Published, null, false, true, false)]
    [InlineData(ArticleStatus.Published, 10, false, true, false)]
    [InlineData(ArticleStatus.Draft, null, false, false, false)]
    [InlineData(ArticleStatus.Draft, 20, false, false, false)]
    [InlineData(ArticleStatus.Draft, 10, false, true, true)]
    [InlineData(ArticleStatus.Archived, 20, false, false, false)]
    [InlineData(ArticleStatus.Archived, 10, false, true, false)]
    [InlineData(ArticleStatus.Archived, 20, true, true, true)]
    public void EnforcesAccessByStatusAndOwnership(
        ArticleStatus status, int? viewerId, bool isAdmin, bool canRead, bool canEdit)
    {
        var article = new Article { AuthorId = 10, Status = status };

        Assert.Equal(canRead, ArticleAccess.CanRead(article, viewerId, isAdmin));
        Assert.Equal(canEdit, ArticleAccess.CanEdit(article, viewerId, isAdmin));
    }

    [Fact]
    public void TagsAreTrimmedAndDeduplicatedBySlug()
    {
        var tags = ArticleTags.Normalize([" EF Core ", "ef core", " PostgreSQL "]);

        Assert.NotNull(tags);
        Assert.Equal(2, tags.Count);
        Assert.Equal("EF Core", tags["ef-core"]);
        Assert.Equal("PostgreSQL", tags["postgresql"]);
    }

    [Fact]
    public void RejectsTooManyTagsAndInvalidTagNames()
    {
        Assert.Null(ArticleTags.Normalize(Enumerable.Repeat("tag", 21).ToList()));
        Assert.Null(ArticleTags.Normalize([" "]));
        Assert.Null(ArticleTags.Normalize([new string('x', 51)]));
    }
}
