using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using OnBoardMe.Core.Common;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Api.Controllers;

/// <summary>Manages knowledge-base categories.</summary>
[ApiController]
[Route("api/[controller]")]
public sealed class CategoriesController(OnBoardMeDbContext database) : CategoryCrudController(database)
{
    /// <summary>Lists all knowledge-base categories.</summary>
    [HttpGet]
    [ProducesResponseType(typeof(IEnumerable<CategoryResponseDto>), StatusCodes.Status200OK)]
    public Task<IActionResult> GetAll(CancellationToken cancellationToken) => ListCategoriesAsync(cancellationToken);

    /// <summary>Gets a category by ID.</summary>
    [HttpGet("{id:int}")]
    [ProducesResponseType(typeof(CategoryResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetById(int id, CancellationToken cancellationToken) => GetCategoryAsync(id, cancellationToken);

    /// <summary>Creates a category as an administrator.</summary>
    [Authorize(Roles = AppRoles.Admin)]
    [HttpPost]
    [ProducesResponseType(typeof(CategoryResponseDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Create(CreateCategoryDto dto, CancellationToken cancellationToken) =>
        SaveCategoryAsync(null, dto, nameof(GetById), cancellationToken);

    /// <summary>Updates a category as an administrator.</summary>
    [Authorize(Roles = AppRoles.Admin)]
    [HttpPut("{id:int}")]
    [ProducesResponseType(typeof(CategoryResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Update(int id, CreateCategoryDto dto, CancellationToken cancellationToken) =>
        SaveCategoryAsync(id, dto, nameof(GetById), cancellationToken);

    /// <summary>Deletes a category as an administrator.</summary>
    [Authorize(Roles = AppRoles.Admin)]
    [HttpDelete("{id:int}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Delete(int id, CancellationToken cancellationToken) => DeleteCategoryAsync(id, cancellationToken);
}
