using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;
using OnBoardMe.Api.Hubs;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Interfaces;

namespace OnBoardMe.Api.Controllers;

/// <summary>
/// Web API controller managing knowledge base articles and documentation.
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
    /// Retrieves all published articles.
    /// </summary>
    [HttpGet]
    [ProducesResponseType(typeof(IEnumerable<ArticleResponseDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetAll(CancellationToken cancellationToken)
    {
        var articles = await _unitOfWork.Articles.GetAllAsync(cancellationToken);
        var response = articles.Select(a => new ArticleResponseDto(
            a.Id,
            a.Title,
            a.Content,
            a.Category,
            a.AuthorId,
            a.Author?.Username,
            a.CreatedAtUtc,
            a.UpdatedAtUtc,
            a.Comments.Count
        ));

        return Ok(response);
    }

    /// <summary>
    /// Retrieves a single article by ID including full details and comments.
    /// </summary>
    [HttpGet("{id:int}")]
    [ProducesResponseType(typeof(ArticleResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetById(int id, CancellationToken cancellationToken)
    {
        var article = await _unitOfWork.Articles.GetWithDetailsAsync(id, cancellationToken);
        if (article is null)
        {
            return NotFound(new { message = $"Article with ID {id} not found." });
        }

        var response = new ArticleResponseDto(
            article.Id,
            article.Title,
            article.Content,
            article.Category,
            article.AuthorId,
            article.Author?.Username,
            article.CreatedAtUtc,
            article.UpdatedAtUtc,
            article.Comments.Count
        );

        return Ok(response);
    }

    /// <summary>
    /// Creates a new knowledge article and notifies connected clients via SignalR.
    /// </summary>
    [HttpPost]
    [ProducesResponseType(typeof(ArticleResponseDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> Create([FromBody] CreateArticleDto dto, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(dto.Title) || string.IsNullOrWhiteSpace(dto.Content))
        {
            return BadRequest(new { message = "Title and Content are required." });
        }

        var article = new Article
        {
            Title = dto.Title,
            Content = dto.Content,
            Category = dto.Category,
            AuthorId = dto.AuthorId
        };

        await _unitOfWork.Articles.AddAsync(article, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var response = new ArticleResponseDto(
            article.Id,
            article.Title,
            article.Content,
            article.Category,
            article.AuthorId,
            null,
            article.CreatedAtUtc,
            article.UpdatedAtUtc,
            0
        );

        await _hubContext.Clients.All.SendAsync("ArticleCreated", response, cancellationToken);
        _logger.LogInformation("New article created with ID: {ArticleId}", article.Id);

        return CreatedAtAction(nameof(GetById), new { id = article.Id }, response);
    }

    /// <summary>
    /// Searches articles by title or content keywords.
    /// </summary>
    [HttpGet("search")]
    [ProducesResponseType(typeof(IEnumerable<ArticleResponseDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> Search([FromQuery] string query, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(query))
        {
            return Ok(Enumerable.Empty<ArticleResponseDto>());
        }

        var articles = await _unitOfWork.Articles.SearchAsync(query, cancellationToken);
        var response = articles.Select(a => new ArticleResponseDto(
            a.Id,
            a.Title,
            a.Content,
            a.Category,
            a.AuthorId,
            a.Author?.Username,
            a.CreatedAtUtc,
            a.UpdatedAtUtc,
            a.Comments.Count
        ));

        return Ok(response);
    }
}

