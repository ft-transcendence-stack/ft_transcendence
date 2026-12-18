using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using OnBoardMe.Api.Services;
using OnBoardMe.Core.Common;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Api.Controllers;

/// <summary>Version 1 of the API-key protected database API.</summary>
[ApiController]
[Authorize(AuthenticationSchemes = ApiKeyAuthenticationHandler.SchemeName)]
[EnableRateLimiting("public-key")]
[Route("api/public/v1")]
public sealed class PublicCatalogController(OnBoardMeDbContext database) : CategoryCrudController(database)
{
    private IQueryable<Article> PublishedArticles =>
        Database.Articles.AsNoTracking().Where(article => article.Status == ArticleStatus.Published);

    private static IQueryable<PublicArticleDto> Project(IQueryable<Article> articles) => articles
        .Select(article => new PublicArticleDto(article.Id, article.Title, article.Content,
            article.CategoryEntity != null ? article.CategoryEntity.Name : article.Category,
            article.ArticleTags.OrderBy(link => link.TagId).Select(link => link.Tag!.Name).ToList()));

    /// <summary>Lists up to 100 published articles after the given article ID.</summary>
    [HttpGet("articles")]
    [ProducesResponseType(typeof(IReadOnlyList<PublicArticleDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> ListArticles(int afterId = 0, CancellationToken cancellationToken = default) =>
        Ok(await Project(PublishedArticles.Where(article => article.Id > afterId).OrderBy(article => article.Id)
            .Take(100)).ToListAsync(cancellationToken));

    /// <summary>Gets a published article by ID.</summary>
    [HttpGet("articles/{id:int}")]
    [ProducesResponseType(typeof(PublicArticleDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetArticle(int id, CancellationToken cancellationToken)
    {
        var article = await Project(PublishedArticles.Where(article => article.Id == id))
            .SingleOrDefaultAsync(cancellationToken);
        return article is null ? NotFound() : Ok(article);
    }

    /// <summary>Lists all knowledge-base categories.</summary>
    [HttpGet("categories")]
    [ProducesResponseType(typeof(IEnumerable<CategoryResponseDto>), StatusCodes.Status200OK)]
    public Task<IActionResult> ListCategories(CancellationToken cancellationToken) => ListCategoriesAsync(cancellationToken);

    /// <summary>Gets a category by ID.</summary>
    [HttpGet("categories/{id:int}")]
    [ProducesResponseType(typeof(CategoryResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetCategory(int id, CancellationToken cancellationToken) => GetCategoryAsync(id, cancellationToken);

    /// <summary>Creates a category using an API key owned by an administrator.</summary>
    [Authorize(Roles = AppRoles.Admin)]
    [HttpPost("categories")]
    [ProducesResponseType(typeof(CategoryResponseDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<IActionResult> CreateCategory(CreateCategoryDto dto, CancellationToken cancellationToken) =>
        SaveCategoryAsync(null, dto, nameof(GetCategory), cancellationToken);

    /// <summary>Updates a category using an API key owned by an administrator.</summary>
    [Authorize(Roles = AppRoles.Admin)]
    [HttpPut("categories/{id:int}")]
    [ProducesResponseType(typeof(CategoryResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<IActionResult> UpdateCategory(int id, CreateCategoryDto dto, CancellationToken cancellationToken) =>
        SaveCategoryAsync(id, dto, nameof(GetCategory), cancellationToken);

    /// <summary>Deletes a category using an API key owned by an administrator.</summary>
    [Authorize(Roles = AppRoles.Admin)]
    [HttpDelete("categories/{id:int}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<IActionResult> DeleteCategory(int id, CancellationToken cancellationToken) =>
        DeleteCategoryAsync(id, cancellationToken);

    /// <summary>Lists up to 100 tags used by published articles.</summary>
    [HttpGet("tags")]
    [ProducesResponseType(typeof(IReadOnlyList<PublicTagDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> ListTags(int afterId = 0, CancellationToken cancellationToken = default) =>
        Ok(await Database.Tags.AsNoTracking()
            .Where(tag => tag.Id > afterId && tag.ArticleTags.Any(link => link.Article!.Status == ArticleStatus.Published))
            .OrderBy(tag => tag.Id).Take(100)
            .Select(tag => new PublicTagDto(tag.Id, tag.Name, tag.Slug)).ToListAsync(cancellationToken));
}
