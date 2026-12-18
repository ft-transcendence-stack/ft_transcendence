using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using OnBoardMe.Core.Common;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Enums;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Api.Controllers;

/// <summary>Lists tags for the knowledge base.</summary>
[ApiController]
[Route("api/tags")]
public sealed class TagsController(OnBoardMeDbContext database) : ControllerBase
{
    /// <summary>Lists tags used on published articles, or all tags for administrators.</summary>
    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<PublicTagDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> List(CancellationToken cancellationToken)
    {
        var isAdmin = User.IsInRole(AppRoles.Admin);
        var tags = await database.Tags.AsNoTracking()
            .Where(tag => isAdmin || tag.ArticleTags.Any(link => link.Article!.Status == ArticleStatus.Published))
            .OrderBy(tag => tag.Name)
            .Select(tag => new PublicTagDto(tag.Id, tag.Name, tag.Slug))
            .ToListAsync(cancellationToken);
        return Ok(tags);
    }
}
