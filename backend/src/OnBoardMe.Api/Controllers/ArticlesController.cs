using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using OnBoardMe.Api.Extensions;
using OnBoardMe.Api.Hubs;
using OnBoardMe.Api.Services;
using OnBoardMe.Core.Common;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;
using OnBoardMe.Core.Interfaces;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Api.Controllers;

/// <summary>
/// Web API controller managing knowledge base articles and documentation lifecycle.
/// Enforces Role-Based Access Control (RBAC) ensuring only administrators can publish, archive, or delete articles.
/// </summary>
[ApiController]
[Route("api/[controller]")]
public class ArticlesController : ControllerBase
{
    private readonly IUnitOfWork _unitOfWork;
    private readonly IHubContext<NotificationHub> _hubContext;
    private readonly ILogger<ArticlesController> _logger;
    private readonly OnBoardMeDbContext _context;
    private readonly ArticleTags _articleTags;

    public ArticlesController(
        IUnitOfWork unitOfWork,
        IHubContext<NotificationHub> hubContext,
        ILogger<ArticlesController> logger,
        OnBoardMeDbContext context,
        ArticleTags articleTags)
    {
        _unitOfWork = unitOfWork;
        _hubContext = hubContext;
        _logger = logger;
        _context = context;
        _articleTags = articleTags;
    }

    /// <summary>
    /// Retrieves all accessible knowledge base articles.
    /// Standard users see published articles; administrators may filter across all publication states.
    /// </summary>
    [HttpGet]
    [ProducesResponseType(typeof(IEnumerable<ArticleResponseDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetAll(
        [FromQuery] ArticleStatus? status,
        [FromQuery] int? categoryId,
        [FromQuery] string? category,
        CancellationToken cancellationToken)
    {
        var isAdmin = User.IsInRole(AppRoles.Admin);
        var effectiveStatus = isAdmin ? status : ArticleStatus.Published;

        var articles = await _unitOfWork.Articles.GetAllWithDetailsAsync(
            effectiveStatus,
            categoryId,
            category,
            cancellationToken
        );

        var response = articles.Select(MapToResponseDto);
        return Ok(response);
    }

    /// <summary>
    /// Retrieves a single article by ID including author, tags, and comment details.
    /// </summary>
    [HttpGet("{id:int}")]
    [ProducesResponseType(typeof(ArticleResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> GetById(int id, CancellationToken cancellationToken)
    {
        var article = await _unitOfWork.Articles.GetWithDetailsAsync(id, cancellationToken);
        if (article is null)
        {
            return Problem($"Article with ID {id} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        if (!ArticleAccess.CanRead(article, User.GetUserId(), User.IsInRole(AppRoles.Admin)))
        {
            return Forbid();
        }

        await _unitOfWork.Articles.IncrementViewCountAsync(id, cancellationToken);
        article.ViewCount++;

        return Ok(MapToResponseDto(article));
    }

    /// <summary>
    /// Creates an article. Members submit drafts; administrators may select the publication status.
    /// </summary>
    [Authorize]
    [HttpPost]
    [ProducesResponseType(typeof(ArticleResponseDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> Create([FromBody] CreateArticleDto dto, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var isAdmin = User.IsInRole(AppRoles.Admin);
        var articleStatus = isAdmin ? dto.Status : ArticleStatus.Draft;
        var category = await ResolveCategoryAsync(dto.CategoryId, dto.Category, cancellationToken);
        var tags = ArticleTags.Normalize(dto.Tags);
        if (!TryValidateArticle(dto.Title, dto.Content, category, tags, dto.Status))
        {
            return ValidationProblem(ModelState);
        }

        var article = new Article
        {
            Title = dto.Title.Trim(),
            Content = dto.Content,
            Category = category!,
            CategoryId = dto.CategoryId,
            AuthorId = currentUserId.Value,
            Status = articleStatus,
            CreatedAtUtc = DateTime.UtcNow
        };

        await using var transaction = await _context.Database.BeginTransactionAsync(cancellationToken);
        await _articleTags.SetAsync(article, tags!, cancellationToken);
        await _unitOfWork.Articles.AddAsync(article, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        // Fetch refreshed article with author details
        var created = await _unitOfWork.Articles.GetWithDetailsAsync(article.Id, cancellationToken);
        var response = MapToResponseDto(created ?? article);

        await BroadcastPublicationAsync("ArticleCreated", response, wasPublished: false, cancellationToken);
        _logger.LogInformation("New article created with ID: {ArticleId} by user {UserId}", article.Id, currentUserId);

        return CreatedAtAction(nameof(GetById), new { id = article.Id }, response);
    }

    /// <summary>
    /// Updates an existing article. Administrators can update any article; standard users may only edit their own draft articles.
    /// </summary>
    [Authorize]
    [HttpPut("{id:int}")]
    [ProducesResponseType(typeof(ArticleResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Update(int id, [FromBody] UpdateArticleDto dto, CancellationToken cancellationToken)
    {
        var article = await _unitOfWork.Articles.GetWithDetailsAsync(id, cancellationToken);
        if (article is null)
        {
            return Problem($"Article with ID {id} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        var currentUserId = User.GetUserId();
        var isAdmin = User.IsInRole(AppRoles.Admin);

        if (!ArticleAccess.CanEdit(article, currentUserId, isAdmin))
        {
            return Forbid();
        }

        var category = await ResolveCategoryAsync(dto.CategoryId, dto.Category, cancellationToken);
        var tags = ArticleTags.Normalize(dto.Tags);
        if (!TryValidateArticle(dto.Title, dto.Content, category, tags, dto.Status ?? article.Status))
        {
            return ValidationProblem(ModelState);
        }

        var wasPublished = article.Status == ArticleStatus.Published;
        article.Title = dto.Title.Trim();
        article.Content = dto.Content;
        article.Category = category!;
        article.CategoryId = dto.CategoryId;
        if (isAdmin && dto.Status is ArticleStatus status)
        {
            article.Status = status;
        }
        article.UpdatedAtUtc = DateTime.UtcNow;

        await using var transaction = await _context.Database.BeginTransactionAsync(cancellationToken);
        await _articleTags.SetAsync(article, tags!, cancellationToken);
        if (!await TrySaveAsync(cancellationToken))
        {
            return ArticleConflict();
        }
        await transaction.CommitAsync(cancellationToken);

        var response = MapToResponseDto(article);

        await BroadcastPublicationAsync("ArticleUpdated", response, wasPublished, cancellationToken);
        _logger.LogInformation("Article {ArticleId} updated by user {UserId}", article.Id, currentUserId);

        return Ok(response);
    }

    /// <summary>
    /// Deletes an article permanently. Restricted to Administrators.
    /// </summary>
    [Authorize(Roles = AppRoles.Admin)]
    [HttpDelete("{id:int}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Delete(int id, CancellationToken cancellationToken)
    {
        var article = await _unitOfWork.Articles.GetByIdAsync(id, cancellationToken);
        if (article is null)
        {
            return Problem($"Article with ID {id} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        _unitOfWork.Articles.Delete(article);
        if (!await TrySaveAsync(cancellationToken))
        {
            return ArticleConflict();
        }

        if (article.Status == ArticleStatus.Published)
        {
            await _hubContext.Clients.Group(NotificationHub.WorkspaceGroup).SendAsync("ArticleDeleted", new { id }, cancellationToken);
        }
        _logger.LogInformation("Article {ArticleId} deleted by Admin", id);

        return NoContent();
    }

    /// <summary>
    /// Updates the publication status (Draft, Published, Archived) of an article. Restricted to Administrators.
    /// </summary>
    [Authorize(Roles = AppRoles.Admin)]
    [HttpPatch("{id:int}/status")]
    [ProducesResponseType(typeof(ArticleResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> ChangeStatus(int id, [FromBody] UpdateArticleStatusDto dto, CancellationToken cancellationToken)
    {
        var article = await _unitOfWork.Articles.GetWithDetailsAsync(id, cancellationToken);
        if (article is null)
        {
            return Problem($"Article with ID {id} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        if (!Enum.IsDefined(dto.Status))
        {
            return Problem("Invalid article status.", statusCode: StatusCodes.Status400BadRequest);
        }

        var wasPublished = article.Status == ArticleStatus.Published;
        article.Status = dto.Status;
        article.UpdatedAtUtc = DateTime.UtcNow;

        if (!await TrySaveAsync(cancellationToken))
        {
            return ArticleConflict();
        }

        var response = MapToResponseDto(article);
        await BroadcastPublicationAsync("ArticleStatusChanged", response, wasPublished, cancellationToken);
        _logger.LogInformation("Article {ArticleId} status changed to {Status}", id, dto.Status);

        return Ok(response);
    }

    /// <summary>
    /// Searches articles by keywords with category/tag filters, sorting, and pagination.
    /// </summary>
    /// <remarks>
    /// Non-admins see published articles only. Sort by newest (default), oldest, views, title, updatedAt, or commentCount.
    /// Title, updatedAt and commentCount support sortOrder values asc and desc.
    /// Category ID takes precedence over category name when both are provided.
    /// Page numbers start at 1; page sizes default to 10 and are capped at 50.
    /// </remarks>
    [HttpGet("search")]
    [ProducesResponseType(typeof(PagedResponseDto<ArticleResponseDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> Search([FromQuery] ArticleSearchQueryDto filters, CancellationToken cancellationToken)
    {
        var isAdmin = User.IsInRole(AppRoles.Admin);
        var effectiveStatus = isAdmin ? null : (ArticleStatus?)ArticleStatus.Published;

        var (items, totalCount) = await _unitOfWork.Articles.SearchAdvancedAsync(
            filters.Query,
            filters.Category,
            filters.CategoryId,
            filters.Tag,
            filters.SortBy,
            filters.Page,
            filters.PageSize,
            effectiveStatus,
            cancellationToken,
            filters.SortOrder
        );

        var mapped = items.Select(MapToResponseDto).ToList();
        var safePage = filters.Page > 0 ? filters.Page : 1;
        var safePageSize = filters.PageSize > 0 ? Math.Min(filters.PageSize, 50) : 10;

        var response = PagedResponseDto<ArticleResponseDto>.Create(mapped, totalCount, safePage, safePageSize);
        return Ok(response);
    }

    private async Task<string?> ResolveCategoryAsync(int? categoryId, string? category, CancellationToken cancellationToken)
    {
        if (categoryId is int id)
        {
            var categoryEntity = await _unitOfWork.Categories.GetByIdAsync(id, cancellationToken);
            return categoryEntity?.Name;
        }

        return category?.Trim();
    }

    private async Task<bool> TrySaveAsync(CancellationToken cancellationToken)
    {
        try
        {
            await _unitOfWork.SaveChangesAsync(cancellationToken);
            return true;
        }
        catch (DbUpdateConcurrencyException)
        {
            return false;
        }
    }

    private ObjectResult ArticleConflict() =>
        Problem("The article changed. Reload it and try again.", statusCode: StatusCodes.Status409Conflict);

    private bool TryValidateArticle(
        string title, string content, string? category, Dictionary<string, string>? tags, ArticleStatus status)
    {
        if (title.Trim().Length < 3 || title.Contains('\0'))
        {
            ModelState.AddModelError("title", "Title must contain at least 3 characters after trimming.");
        }
        if (string.IsNullOrWhiteSpace(content) || content.Contains('\0'))
        {
            ModelState.AddModelError("content", "Article content is required.");
        }
        if (string.IsNullOrWhiteSpace(category) || category.Contains('\0'))
        {
            ModelState.AddModelError("category", "Provide a category name or an existing category ID.");
        }
        if (tags is null)
        {
            ModelState.AddModelError("tags", "Provide at most 20 tags, each containing 1 to 50 characters.");
        }
        if (!Enum.IsDefined(status))
        {
            ModelState.AddModelError("status", "Invalid article status.");
        }

        return ModelState.IsValid;
    }

    private Task BroadcastPublicationAsync(
        string eventName, ArticleResponseDto article, bool wasPublished, CancellationToken cancellationToken)
    {
        if (article.Status == ArticleStatus.Published)
        {
            return _hubContext.Clients.Group(NotificationHub.WorkspaceGroup).SendAsync(eventName, article, cancellationToken);
        }

        return wasPublished
            ? _hubContext.Clients.Group(NotificationHub.WorkspaceGroup).SendAsync("ArticleDeleted", new { id = article.Id }, cancellationToken)
            : Task.CompletedTask;
    }

    private static ArticleResponseDto MapToResponseDto(Article a)
    {
        var tagList = a.ArticleTags?
            .Where(at => at.Tag != null)
            .Select(at => at.Tag!.Name)
            .ToList() ?? new List<string>();

        return new ArticleResponseDto(
            a.Id,
            a.Title,
            a.Content,
            a.CategoryEntity?.Name ?? a.Category,
            a.CategoryId,
            a.Status,
            a.ViewCount,
            a.AuthorId,
            a.Author?.Username,
            tagList,
            a.CreatedAtUtc,
            a.UpdatedAtUtc,
            a.Comments?.Count ?? 0
        );
    }
}
