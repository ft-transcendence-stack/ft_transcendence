using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using OnBoardMe.Core.Common;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Interfaces;

namespace OnBoardMe.Api.Controllers;

/// <summary>
/// Web API controller managing article categories.
/// Administrative operations (create, update, delete) are strictly restricted to Administrators.
/// </summary>
[ApiController]
[Route("api/[controller]")]
public class CategoriesController : ControllerBase
{
    private readonly IUnitOfWork _unitOfWork;
    private readonly ILogger<CategoriesController> _logger;

    public CategoriesController(IUnitOfWork unitOfWork, ILogger<CategoriesController> logger)
    {
        _unitOfWork = unitOfWork;
        _logger = logger;
    }

    /// <summary>
    /// Retrieves all categories available for classifying articles.
    /// </summary>
    [HttpGet]
    [ProducesResponseType(typeof(IEnumerable<CategoryResponseDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> GetAll(CancellationToken cancellationToken)
    {
        var categories = await _unitOfWork.Categories.GetAllAsync(cancellationToken);
        var response = categories.Select(c => new CategoryResponseDto(
            c.Id,
            c.Name,
            c.Slug,
            c.Description,
            c.Articles?.Count ?? 0,
            c.CreatedAtUtc
        ));

        return Ok(response);
    }

    /// <summary>
    /// Retrieves a category by ID.
    /// </summary>
    [HttpGet("{id:int}")]
    [ProducesResponseType(typeof(CategoryResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetById(int id, CancellationToken cancellationToken)
    {
        var category = await _unitOfWork.Categories.GetByIdAsync(id, cancellationToken);
        if (category is null)
        {
            return NotFound(new { message = $"Category with ID {id} not found." });
        }

        return Ok(new CategoryResponseDto(
            category.Id,
            category.Name,
            category.Slug,
            category.Description,
            category.Articles?.Count ?? 0,
            category.CreatedAtUtc
        ));
    }

    /// <summary>
    /// Creates a new category. Restricted to Administrators.
    /// </summary>
    [Authorize(Roles = AppRoles.Admin)]
    [HttpPost]
    [ProducesResponseType(typeof(CategoryResponseDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Create([FromBody] CreateCategoryDto dto, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(dto.Name))
        {
            return BadRequest(new { message = "Category name is required." });
        }

        var slug = !string.IsNullOrWhiteSpace(dto.Slug)
            ? dto.Slug.Trim().ToLower()
            : dto.Name.Trim().ToLower().Replace(" ", "-");

        var existing = await _unitOfWork.Categories.FindAsync(c => c.Slug == slug, cancellationToken);
        if (existing.Any())
        {
            return BadRequest(new { message = "A category with this name or slug already exists." });
        }

        var category = new Category
        {
            Name = dto.Name.Trim(),
            Slug = slug,
            Description = dto.Description?.Trim() ?? string.Empty,
            CreatedAtUtc = DateTime.UtcNow
        };

        await _unitOfWork.Categories.AddAsync(category, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var response = new CategoryResponseDto(
            category.Id,
            category.Name,
            category.Slug,
            category.Description,
            0,
            category.CreatedAtUtc
        );

        _logger.LogInformation("Category created: {Name} (ID: {CategoryId})", category.Name, category.Id);
        return CreatedAtAction(nameof(GetById), new { id = category.Id }, response);
    }

    /// <summary>
    /// Updates an existing category. Restricted to Administrators.
    /// </summary>
    [Authorize(Roles = AppRoles.Admin)]
    [HttpPut("{id:int}")]
    [ProducesResponseType(typeof(CategoryResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Update(int id, [FromBody] CreateCategoryDto dto, CancellationToken cancellationToken)
    {
        var category = await _unitOfWork.Categories.GetByIdAsync(id, cancellationToken);
        if (category is null)
        {
            return NotFound(new { message = $"Category with ID {id} not found." });
        }

        category.Name = dto.Name.Trim();
        if (!string.IsNullOrWhiteSpace(dto.Slug))
        {
            category.Slug = dto.Slug.Trim().ToLower();
        }
        category.Description = dto.Description?.Trim() ?? string.Empty;
        category.UpdatedAtUtc = DateTime.UtcNow;

        _unitOfWork.Categories.Update(category);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var response = new CategoryResponseDto(
            category.Id,
            category.Name,
            category.Slug,
            category.Description,
            category.Articles?.Count ?? 0,
            category.CreatedAtUtc
        );

        return Ok(response);
    }

    /// <summary>
    /// Deletes a category. Restricted to Administrators.
    /// </summary>
    [Authorize(Roles = AppRoles.Admin)]
    [HttpDelete("{id:int}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Delete(int id, CancellationToken cancellationToken)
    {
        var category = await _unitOfWork.Categories.GetByIdAsync(id, cancellationToken);
        if (category is null)
        {
            return NotFound(new { message = $"Category with ID {id} not found." });
        }

        _unitOfWork.Categories.Delete(category);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        return NoContent();
    }
}

