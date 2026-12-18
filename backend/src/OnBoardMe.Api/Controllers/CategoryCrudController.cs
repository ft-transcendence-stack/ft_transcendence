using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Api.Controllers;

/// <summary>Shared category operations for the application and API-key controllers.</summary>
public abstract class CategoryCrudController(OnBoardMeDbContext database) : ControllerBase
{
    protected OnBoardMeDbContext Database { get; } = database;

    private static IQueryable<CategoryResponseDto> Project(IQueryable<Category> categories) => categories.AsNoTracking()
        .Select(category => new CategoryResponseDto(category.Id, category.Name, category.Slug, category.Description,
            category.Articles.Count(article => article.Status == ArticleStatus.Published), category.CreatedAtUtc));

    protected async Task<IActionResult> ListCategoriesAsync(CancellationToken cancellationToken) =>
        Ok(await Project(Database.Categories.OrderBy(category => category.Name)).ToListAsync(cancellationToken));

    protected async Task<IActionResult> GetCategoryAsync(int id, CancellationToken cancellationToken)
    {
        var category = await Project(Database.Categories.Where(category => category.Id == id))
            .SingleOrDefaultAsync(cancellationToken);
        return category is null ? NotFound() : Ok(category);
    }

    protected async Task<IActionResult> SaveCategoryAsync(
        int? id, CreateCategoryDto dto, string getAction, CancellationToken cancellationToken)
    {
        var name = dto.Name.Trim();
        if (name.Length < 2 || name.Contains('\0') ||
            dto.Slug?.Contains('\0') == true || dto.Description?.Contains('\0') == true)
        {
            return Problem("Provide a category name of at least two characters and valid slug and description text.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var category = id.HasValue
            ? await Database.Categories.FindAsync([id.Value], cancellationToken)
            : new Category { CreatedAtUtc = DateTime.UtcNow };
        if (category is null)
        {
            return NotFound();
        }

        category.Name = name;
        category.Slug = !string.IsNullOrWhiteSpace(dto.Slug)
            ? dto.Slug.Trim().ToLowerInvariant()
            : id.HasValue ? category.Slug : name.ToLowerInvariant().Replace(' ', '-');
        category.Description = dto.Description?.Trim() ?? string.Empty;
        if (!id.HasValue)
        {
            Database.Categories.Add(category);
        }
        else
        {
            category.UpdatedAtUtc = DateTime.UtcNow;
        }

        try
        {
            await Database.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateConcurrencyException)
        {
            return NotFound();
        }
        catch (DbUpdateException exception) when (exception.InnerException is PostgresException
               { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_categories_Name" or "IX_categories_Slug" })
        {
            return Problem("A category with this name or slug already exists.", statusCode: StatusCodes.Status409Conflict);
        }

        var response = await Project(Database.Categories.Where(item => item.Id == category.Id)).SingleAsync(cancellationToken);
        return id.HasValue ? Ok(response) : CreatedAtAction(getAction, new { id = category.Id }, response);
    }

    protected async Task<IActionResult> DeleteCategoryAsync(int id, CancellationToken cancellationToken)
    {
        var count = await Database.Categories.Where(category => category.Id == id).ExecuteDeleteAsync(cancellationToken);
        return count == 0 ? NotFound() : NoContent();
    }
}
