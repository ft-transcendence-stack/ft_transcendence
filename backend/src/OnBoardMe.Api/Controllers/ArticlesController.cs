using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using OnBoardMe.Api.Hubs;
using OnBoardMe.Core.Common;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;
using OnBoardMe.Core.Interfaces;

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

    public ArticlesController(
        IUnitOfWork unitOfWork,
        IHubContext<NotificationHub> hubContext,
        ILogger<ArticlesController> logger)
    {
        _unitOfWork = unitOfWork;
        _hubContext = hubContext;
        _logger = logger;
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
            return NotFound(new { message = $"Article with ID {id} not found." });
        }

        // If article is not published, only the author or an admin can access it
        if (article.Status != ArticleStatus.Published)
        {
            var currentUserId = GetCurrentUserId();
            var isAdmin = User.IsInRole(AppRoles.Admin);

            if (!isAdmin && article.AuthorId != currentUserId)
            {
                return Forbid();
            }
        }

        // Increment article view count asynchronously
        await _unitOfWork.Articles.IncrementViewCountAsync(id, cancellationToken);

        return Ok(MapToResponseDto(article));
    }

    /// <summary>
    /// Creates a new knowledge article. Author is automatically determined from authenticated JWT credentials.
    /// </summary>
    [Authorize]
    [HttpPost]
    [ProducesResponseType(typeof(ArticleResponseDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> Create([FromBody] CreateArticleDto dto, CancellationToken cancellationToken)
    {
        var currentUserId = GetCurrentUserId();
        if (currentUserId is null)
        {
            return Unauthorized(new { message = "Authentication token is missing or invalid." });
        }

        var isAdmin = User.IsInRole(AppRoles.Admin);
        // Non-admins can publish or save as draft; status is respected
        var articleStatus = isAdmin ? dto.Status : ArticleStatus.Published;

        var article = new Article
        {
            Title = dto.Title.Trim(),
            Content = dto.Content,
            Category = dto.Category.Trim(),
            CategoryId = dto.CategoryId,
            AuthorId = currentUserId.Value,
            Status = articleStatus,
            CreatedAtUtc = DateTime.UtcNow
        };

        // Attach tags if provided
        if (dto.Tags is { Count: > 0 })
        {
            await AttachTagsToArticleAsync(article, dto.Tags, cancellationToken);
        }

        await _unitOfWork.Articles.AddAsync(article, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        // Fetch refreshed article with author details
        var created = await _unitOfWork.Articles.GetWithDetailsAsync(article.Id, cancellationToken);
        var response = MapToResponseDto(created ?? article);

        // Real-time broadcast to connected clients
        await _hubContext.Clients.All.SendAsync("ArticleCreated", response, cancellationToken);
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
    public async Task<IActionResult> Update(int id, [FromBody] UpdateArticleDto dto, CancellationToken cancellationToken)
    {
        var article = await _unitOfWork.Articles.GetWithDetailsAsync(id, cancellationToken);
        if (article is null)
        {
            return NotFound(new { message = $"Article with ID {id} not found." });
        }

        var currentUserId = GetCurrentUserId();
        var isAdmin = User.IsInRole(AppRoles.Admin);

        // RBAC check: only admins can edit published docs; authors can only edit their own drafts
        if (!isAdmin)
        {
            if (article.AuthorId != currentUserId)
            {
                return Forbid();
            }

            if (article.Status == ArticleStatus.Published)
            {
                return StatusCode(StatusCodes.Status403Forbidden, 
                    new { message = "Published articles can only be edited by an Administrator." });
            }
        }

        article.Title = dto.Title.Trim();
        article.Content = dto.Content;
        article.Category = dto.Category.Trim();
        article.CategoryId = dto.CategoryId;
        if (isAdmin)
        {
            article.Status = dto.Status;
        }
        article.UpdatedAtUtc = DateTime.UtcNow;

        // Update tags
        article.ArticleTags.Clear();
        if (dto.Tags is { Count: > 0 })
        {
            await AttachTagsToArticleAsync(article, dto.Tags, cancellationToken);
        }

        _unitOfWork.Articles.Update(article);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var response = MapToResponseDto(article);

        // Real-time broadcast
        await _hubContext.Clients.All.SendAsync("ArticleUpdated", response, cancellationToken);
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
    public async Task<IActionResult> Delete(int id, CancellationToken cancellationToken)
    {
        var article = await _unitOfWork.Articles.GetByIdAsync(id, cancellationToken);
        if (article is null)
        {
            return NotFound(new { message = $"Article with ID {id} not found." });
        }

        _unitOfWork.Articles.Delete(article);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        // Real-time broadcast of deletion
        await _hubContext.Clients.All.SendAsync("ArticleDeleted", new { id }, cancellationToken);
        _logger.LogInformation("Article {ArticleId} deleted by Admin", id);

        return NoContent();
    }

    /// <summary>
    /// Updates the publication status (Draft, Published, Archived) of an article. Restricted to Administrators.
    /// </summary>
    [Authorize(Roles = AppRoles.Admin)]
    [HttpPatch("{id:int}/status")]
    [ProducesResponseType(typeof(ArticleResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ChangeStatus(int id, [FromBody] UpdateArticleStatusDto dto, CancellationToken cancellationToken)
    {
        var article = await _unitOfWork.Articles.GetWithDetailsAsync(id, cancellationToken);
        if (article is null)
        {
            return NotFound(new { message = $"Article with ID {id} not found." });
        }

        article.Status = dto.Status;
        article.UpdatedAtUtc = DateTime.UtcNow;

        _unitOfWork.Articles.Update(article);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var response = MapToResponseDto(article);
        await _hubContext.Clients.All.SendAsync("ArticleStatusChanged", response, cancellationToken);
        _logger.LogInformation("Article {ArticleId} status changed to {Status}", id, dto.Status);

        return Ok(response);
    }

    /// <summary>
    /// Searches published articles by keywords with category/tag filters, sorting, and pagination.
    /// </summary>
    [HttpGet("search")]
    [ProducesResponseType(typeof(PagedResponseDto<ArticleResponseDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> Search([FromQuery] ArticleSearchQueryDto query, CancellationToken cancellationToken)
    {
        var isAdmin = User.IsInRole(AppRoles.Admin);
        var effectiveStatus = isAdmin ? null : (ArticleStatus?)ArticleStatus.Published;

        var (items, totalCount) = await _unitOfWork.Articles.SearchAdvancedAsync(
            query.Query,
            query.Category,
            query.CategoryId,
            query.Tag,
            query.SortBy,
            query.Page,
            query.PageSize,
            effectiveStatus,
            cancellationToken
        );

        var mapped = items.Select(MapToResponseDto).ToList();
        var safePage = query.Page > 0 ? query.Page : 1;
        var safePageSize = query.PageSize > 0 ? (query.PageSize > 50 ? 50 : query.PageSize) : 10;

        var response = PagedResponseDto<ArticleResponseDto>.Create(mapped, totalCount, safePage, safePageSize);
        return Ok(response);
    }

    private int? GetCurrentUserId()
    {
        var claim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        return int.TryParse(claim, out var id) ? id : null;
    }

    private async Task AttachTagsToArticleAsync(Article article, IEnumerable<string> tagNames, CancellationToken cancellationToken)
    {
        foreach (var rawName in tagNames)
        {
            var cleanName = rawName.Trim();
            if (string.IsNullOrWhiteSpace(cleanName)) continue;

            var slug = cleanName.ToLower().Replace(" ", "-");
            var existingTags = await _unitOfWork.Tags.FindAsync(t => t.Slug == slug, cancellationToken);
            var tag = existingTags.FirstOrDefault();

            if (tag is null)
            {
                tag = new Tag
                {
                    Name = cleanName,
                    Slug = slug,
                    CreatedAtUtc = DateTime.UtcNow
                };
                await _unitOfWork.Tags.AddAsync(tag, cancellationToken);
            }

            article.ArticleTags.Add(new ArticleTag
            {
                Article = article,
                Tag = tag,
                CreatedAtUtc = DateTime.UtcNow
            });
        }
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
            a.Category,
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
