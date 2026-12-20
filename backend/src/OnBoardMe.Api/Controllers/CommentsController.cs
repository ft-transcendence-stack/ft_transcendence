using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using OnBoardMe.Api.Extensions;
using OnBoardMe.Api.Services;
using OnBoardMe.Core.Common;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Interfaces;

namespace OnBoardMe.Api.Controllers;

/// <summary>
/// Web API controller managing comments and live discussions on knowledge articles.
/// Features real-time broadcast of comment events via SignalR to connected article discussion rooms.
/// </summary>
[ApiController]
public class CommentsController : ControllerBase
{
    private readonly IUnitOfWork _unitOfWork;
    private readonly ArticleCommentEvents _events;
    private readonly ILogger<CommentsController> _logger;

    public CommentsController(
        IUnitOfWork unitOfWork,
        ArticleCommentEvents events,
        ILogger<CommentsController> logger)
    {
        _unitOfWork = unitOfWork;
        _events = events;
        _logger = logger;
    }

    /// <summary>
    /// Retrieves all comments for a specific knowledge article.
    /// </summary>
    [HttpGet("api/articles/{articleId:int}/comments")]
    [ProducesResponseType(typeof(IEnumerable<CommentResponseDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetCommentsByArticle(int articleId, CancellationToken cancellationToken)
    {
        var article = await _unitOfWork.Articles.GetByIdAsync(articleId, cancellationToken);
        if (article is null)
        {
            return Problem($"Article with ID {articleId} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        if (!ArticleAccess.CanRead(article, User.GetUserId(), User.IsInRole(AppRoles.Admin)))
        {
            return Forbid();
        }

        var comments = await _unitOfWork.Comments.GetByArticleIdAsync(articleId, cancellationToken);
        var response = comments.Select(MapToResponseDto);

        return Ok(response);
    }

    /// <summary>
    /// Adds a new comment to an article and broadcasts it to active room participants in real time.
    /// </summary>
    [Authorize]
    [HttpPost("api/articles/{articleId:int}/comments")]
    [ProducesResponseType(typeof(CommentResponseDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> CreateComment(
        int articleId,
        [FromBody] CreateCommentDto dto,
        CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        if (string.IsNullOrWhiteSpace(dto.Content))
        {
            return Problem("Comment content cannot be empty.", statusCode: StatusCodes.Status400BadRequest);
        }

        if (InputText.ContainsNull(dto.Content))
        {
            return Problem("Comment contains invalid characters.", statusCode: StatusCodes.Status400BadRequest);
        }

        var article = await _unitOfWork.Articles.GetByIdAsync(articleId, cancellationToken);
        if (article is null)
        {
            return Problem($"Article with ID {articleId} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        if (!ArticleAccess.CanRead(article, currentUserId, User.IsInRole(AppRoles.Admin)))
        {
            return Forbid();
        }

        var comment = new Comment
        {
            ArticleId = articleId,
            AuthorId = currentUserId.Value,
            Content = dto.Content.Trim(),
            CreatedAtUtc = DateTime.UtcNow
        };

        await _unitOfWork.Comments.AddAsync(comment, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var created = await _unitOfWork.Comments.GetWithAuthorAsync(comment.Id, cancellationToken);
        var response = MapToResponseDto(created ?? comment);

        await _events.SendAsync(articleId, "CommentAdded", response, cancellationToken);
        _logger.LogInformation("Comment {CommentId} added to article {ArticleId} by user {UserId}", comment.Id, articleId, currentUserId);

        return StatusCode(StatusCodes.Status201Created, response);
    }

    /// <summary>
    /// Edits an existing comment. Permitted only for the comment's author or an Administrator.
    /// </summary>
    [Authorize]
    [HttpPut("api/comments/{id:int}")]
    [ProducesResponseType(typeof(CommentResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UpdateComment(
        int id,
        [FromBody] UpdateCommentDto dto,
        CancellationToken cancellationToken)
    {
        var comment = await _unitOfWork.Comments.GetWithAuthorAsync(id, cancellationToken);
        if (comment is null)
        {
            return Problem($"Comment with ID {id} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        var currentUserId = User.GetUserId();
        if (!await CanManageCommentAsync(comment, currentUserId, cancellationToken))
        {
            return Forbid();
        }

        if (string.IsNullOrWhiteSpace(dto.Content))
        {
            return Problem("Comment content cannot be empty.", statusCode: StatusCodes.Status400BadRequest);
        }

        if (InputText.ContainsNull(dto.Content))
        {
            return Problem("Comment contains invalid characters.", statusCode: StatusCodes.Status400BadRequest);
        }

        comment.Content = dto.Content.Trim();
        comment.UpdatedAtUtc = DateTime.UtcNow;

        _unitOfWork.Comments.Update(comment);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var response = MapToResponseDto(comment);

        await _events.SendAsync(comment.ArticleId, "CommentUpdated", response, cancellationToken);
        _logger.LogInformation("Comment {CommentId} updated by user {UserId}", id, currentUserId);

        return Ok(response);
    }

    /// <summary>
    /// Deletes a comment. Permitted for the author or an Administrator (content moderation).
    /// </summary>
    [Authorize]
    [HttpDelete("api/comments/{id:int}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteComment(int id, CancellationToken cancellationToken)
    {
        var comment = await _unitOfWork.Comments.GetByIdAsync(id, cancellationToken);
        if (comment is null)
        {
            return Problem($"Comment with ID {id} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        var currentUserId = User.GetUserId();
        if (!await CanDeleteCommentAsync(comment, currentUserId, cancellationToken))
        {
            return Forbid();
        }

        var articleId = comment.ArticleId;
        _unitOfWork.Comments.Delete(comment);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        await _events.SendAsync(articleId, "CommentDeleted", new { id, articleId }, cancellationToken);
        _logger.LogInformation("Comment {CommentId} deleted by user {UserId}", id, currentUserId);

        return NoContent();
    }

    private async Task<bool> CanManageCommentAsync(Comment comment, int? userId, CancellationToken cancellationToken)
    {
        var isAdmin = User.IsInRole(AppRoles.Admin);
        if (!isAdmin && comment.AuthorId != userId)
        {
            return false;
        }

        var article = await _unitOfWork.Articles.GetByIdAsync(comment.ArticleId, cancellationToken);
        return article is not null && ArticleAccess.CanRead(article, userId, isAdmin);
    }

    private async Task<bool> CanDeleteCommentAsync(Comment comment, int? userId, CancellationToken cancellationToken)
    {
        var isAdmin = User.IsInRole(AppRoles.Admin);
        var isModerator = User.IsInRole(AppRoles.Moderator);
        if (!isAdmin && !isModerator && comment.AuthorId != userId)
        {
            return false;
        }

        var article = await _unitOfWork.Articles.GetByIdAsync(comment.ArticleId, cancellationToken);
        return article is not null && ArticleAccess.CanRead(article, userId, isAdmin);
    }

    private static CommentResponseDto MapToResponseDto(Comment c)
    {
        return new CommentResponseDto(
            c.Id,
            c.ArticleId,
            c.Content,
            c.AuthorId,
            c.Author?.Username,
            c.Author?.AvatarUrl,
            c.CreatedAtUtc,
            c.UpdatedAtUtc
        );
    }
}

