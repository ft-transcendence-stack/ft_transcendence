using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using OnBoardMe.Api.Extensions;
using OnBoardMe.Api.Services;
using OnBoardMe.Core.Common;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Api.Controllers;

/// <summary>Manages article attachments and serves validated avatars.</summary>
[ApiController]
public class FilesController(OnBoardMeDbContext database) : ControllerBase
{
    /// <summary>Lists attachments visible to the caller on this article.</summary>
    [HttpGet("/api/articles/{articleId:int}/attachments")]
    [ProducesResponseType(typeof(IReadOnlyList<AttachmentDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> List(int articleId, CancellationToken cancellationToken)
    {
        var article = await database.Articles.FindAsync([articleId], cancellationToken);
        if (article is null)
        {
            return NotFound();
        }

        if (!ArticleAccess.CanRead(article, User.GetUserId(), User.IsInRole(AppRoles.Admin)))
        {
            return StatusCode(StatusCodes.Status403Forbidden);
        }

        var attachments = await database.FileAttachments
            .Where(file => file.ArticleId == articleId && file.Type == AttachmentType.ArticleAttachment && file.Content != null)
            .OrderBy(file => file.Id)
            .Select(file => new { file.Id, file.OriginalFileName, file.ContentType, file.FileSizeBytes, file.CreatedAtUtc })
            .ToListAsync(cancellationToken);
        return Ok(attachments.Select(file => Map(file.Id, file.OriginalFileName, file.ContentType, file.FileSizeBytes, file.CreatedAtUtc)));
    }

    /// <summary>Uploads a PNG, JPEG, WebP, PDF, or UTF-8 text attachment up to 10 MiB.</summary>
    [Authorize]
    [HttpPost("/api/articles/{articleId:int}/attachments")]
    [EnableRateLimiting("uploads")]
    [RequestSizeLimit(FileUploads.MaxMultipartSize)]
    [RequestFormLimits(MultipartBodyLengthLimit = FileUploads.MaxMultipartSize)]
    [ProducesResponseType(typeof(AttachmentDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status413PayloadTooLarge)]
    public async Task<IActionResult> Upload(int articleId, IFormFile file, CancellationToken cancellationToken)
    {
        var userId = User.GetUserId()!.Value;
        var upload = await FileUploads.ReadAsync(file, userId, AttachmentType.ArticleAttachment, cancellationToken);
        if (upload is null)
        {
            return Problem("Provide a supported attachment no larger than 10 MiB.", statusCode: StatusCodes.Status400BadRequest);
        }

        await using var transaction = await database.Database.BeginTransactionAsync(cancellationToken);
        var article = await LockArticleAsync(articleId, cancellationToken);
        if (article is null)
        {
            return NotFound();
        }

        if (!ArticleAccess.CanEdit(article, userId, User.IsInRole(AppRoles.Admin)))
        {
            return Forbid();
        }

        upload.ArticleId = articleId;
        database.FileAttachments.Add(upload);
        await database.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        var response = Map(upload.Id, upload.OriginalFileName, upload.ContentType, upload.FileSizeBytes, upload.CreatedAtUtc);
        return CreatedAtAction(nameof(GetAttachment), new { id = upload.Id }, response);
    }

    /// <summary>Downloads a visible attachment or previews a raster image inline.</summary>
    [HttpGet("/api/files/{id:int}")]
    [ProducesResponseType(typeof(FileResult), StatusCodes.Status200OK, "application/octet-stream")]
    [ProducesResponseType(StatusCodes.Status206PartialContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status416RangeNotSatisfiable)]
    public async Task<IActionResult> GetAttachment(int id, bool download = false, CancellationToken cancellationToken = default)
    {
        var userId = User.GetUserId();
        var isAdmin = User.IsInRole(AppRoles.Admin);
        var file = await database.FileAttachments.AsNoTracking()
            .Where(file => file.Id == id && file.Type == AttachmentType.ArticleAttachment &&
                file.Content != null && file.ArticleId != null)
            .Select(file => new
            {
                file.OriginalFileName,
                file.ContentType,
                Content = file.Article!.Status == ArticleStatus.Published ||
                    isAdmin || file.Article.AuthorId == userId ? file.Content : null
            })
            .SingleOrDefaultAsync(cancellationToken);
        if (file is null)
        {
            return NotFound();
        }

        if (file.Content is null)
        {
            return StatusCode(StatusCodes.Status403Forbidden);
        }

        SetFileHeaders();
        return File(file.Content, file.ContentType,
            download || !FileUploads.CanPreview(file.ContentType) ? file.OriginalFileName : null,
            enableRangeProcessing: true);
    }

    /// <summary>Removes an attachment as an editor of the parent article.</summary>
    [Authorize]
    [HttpDelete("/api/articles/{articleId:int}/attachments/{attachmentId:int}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Delete(int articleId, int attachmentId, CancellationToken cancellationToken)
    {
        await using var transaction = await database.Database.BeginTransactionAsync(cancellationToken);
        var article = await LockArticleAsync(articleId, cancellationToken);
        if (article is null)
        {
            return NotFound();
        }

        if (!ArticleAccess.CanEdit(article, User.GetUserId(), User.IsInRole(AppRoles.Admin)))
        {
            return Forbid();
        }

        var count = await database.FileAttachments.Where(file => file.Id == attachmentId &&
                file.Type == AttachmentType.ArticleAttachment && file.ArticleId == articleId)
            .ExecuteDeleteAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return count == 1 ? NoContent() : NotFound();
    }

    /// <summary>Serves the user's current managed avatar.</summary>
    [HttpGet("/api/files/avatars/{userId:int}")]
    [ProducesResponseType(typeof(FileResult), StatusCodes.Status200OK, "image/png", "image/jpeg", "image/webp")]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetAvatar(int userId, CancellationToken cancellationToken)
    {
        var file = await database.FileAttachments.AsNoTracking()
            .Where(file => file.Type == AttachmentType.Avatar && file.UploaderId == userId &&
                file.Content != null && file.Uploader!.AvatarUrl == file.FilePath)
            .Select(file => new { file.Content, file.ContentType })
            .SingleOrDefaultAsync(cancellationToken);
        if (file is null)
        {
            return NotFound();
        }

        SetFileHeaders();
        return File(file.Content!, file.ContentType);
    }

    /// <summary>Serves the default avatar for accounts without a custom image.</summary>
    [HttpGet("/api/files/avatars/default")]
    [ProducesResponseType(typeof(FileResult), StatusCodes.Status200OK, "image/svg+xml")]
    public IActionResult GetDefaultAvatar()
    {
        Response.Headers.XContentTypeOptions = "nosniff";
        return Content("""
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
              <rect width="64" height="64" rx="12" fill="#e2e8f0"/>
              <circle cx="32" cy="24" r="10" fill="#64748b"/>
              <path d="M12 54a20 20 0 0 1 40 0" fill="#64748b"/>
            </svg>
            """, "image/svg+xml");
    }

    /// <summary>Replaces the signed-in user's avatar with a PNG, JPEG, or WebP image up to 2 MiB.</summary>
    [Authorize]
    [HttpPut("/api/users/me/avatar")]
    [EnableRateLimiting("uploads")]
    [RequestSizeLimit(FileUploads.MaxAvatarSize + 64 * 1024)]
    [RequestFormLimits(MultipartBodyLengthLimit = FileUploads.MaxAvatarSize + 64 * 1024)]
    [ProducesResponseType(typeof(AvatarDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status413PayloadTooLarge)]
    public async Task<IActionResult> UploadAvatar(IFormFile file, CancellationToken cancellationToken)
    {
        var userId = User.GetUserId()!.Value;
        var upload = await FileUploads.ReadAsync(file, userId, AttachmentType.Avatar, cancellationToken);
        if (upload is null)
        {
            return Problem("Provide a PNG, JPEG, or WebP image no larger than 2 MiB.", statusCode: StatusCodes.Status400BadRequest);
        }

        var url = $"{FileUploads.AvatarUrl(userId)}?v={upload.StoredFileName}";
        upload.FilePath = url;
        await using var transaction = await database.Database.BeginTransactionAsync(cancellationToken);
        await SetAvatarUrlAsync(userId, url, cancellationToken);
        await RemoveAvatarFilesAsync(userId, cancellationToken);
        database.FileAttachments.Add(upload);
        await database.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return Ok(new AvatarDto(url));
    }

    /// <summary>Restores the signed-in user's default avatar and removes the managed image.</summary>
    [Authorize]
    [HttpDelete("/api/users/me/avatar")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> DeleteAvatar(CancellationToken cancellationToken)
    {
        var userId = User.GetUserId()!.Value;
        await using var transaction = await database.Database.BeginTransactionAsync(cancellationToken);
        await SetAvatarUrlAsync(userId, null, cancellationToken);
        await RemoveAvatarFilesAsync(userId, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return NoContent();
    }

    private Task<int> SetAvatarUrlAsync(int userId, string? url, CancellationToken cancellationToken) =>
        database.Users.Where(user => user.Id == userId)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(user => user.AvatarUrl, url)
                .SetProperty(user => user.UpdatedAtUtc, DateTime.UtcNow), cancellationToken);

    private Task<int> RemoveAvatarFilesAsync(int userId, CancellationToken cancellationToken) =>
        database.FileAttachments.Where(file => file.Type == AttachmentType.Avatar && file.UploaderId == userId)
            .ExecuteDeleteAsync(cancellationToken);

    private async Task<Article?> LockArticleAsync(int id, CancellationToken cancellationToken)
    {
        var rows = await database.Articles
            .FromSqlInterpolated($"""SELECT * FROM articles WHERE "Id" = {id} FOR SHARE""")
            .AsNoTracking().ToListAsync(cancellationToken);
        return rows.SingleOrDefault();
    }

    private void SetFileHeaders()
    {
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, no-store";
    }

    private static AttachmentDto Map(int id, string name, string contentType, long size, DateTime created) =>
        new(id, name, contentType, size, created, $"/api/files/{id}?download=true",
            FileUploads.CanPreview(contentType) ? $"/api/files/{id}" : null);
}
