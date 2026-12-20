using System.Security.Cryptography;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using OnBoardMe.Api.Extensions;
using OnBoardMe.Api.Services;
using OnBoardMe.Core.Common;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Api.Controllers;

/// <summary>Issues and revokes public API keys for the current user.</summary>
[ApiController]
[Authorize]
[Route("api/api-keys")]
public sealed class ApiKeysController(OnBoardMeDbContext database) : ControllerBase
{
    /// <summary>Lists the current user's key metadata without exposing key material.</summary>
    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<ApiKeySummaryDto>), StatusCodes.Status200OK)]
    public async Task<IActionResult> List(CancellationToken cancellationToken)
    {
        var userId = User.GetUserId()!.Value;
        var keys = await database.ApiKeys.AsNoTracking().Where(key => key.OwnerId == userId)
            .OrderByDescending(key => key.Id)
            .Select(key => new ApiKeySummaryDto(key.Id, key.Name, key.IsActive, key.RateLimitPerMinute, key.CreatedAtUtc))
            .ToListAsync(cancellationToken);
        return Ok(keys);
    }

    /// <summary>Creates a key and returns its secret once. Keep the returned secret private.</summary>
    [HttpPost]
    [ProducesResponseType(typeof(CreatedApiKeyDto), StatusCodes.Status201Created)]
    public async Task<IActionResult> Create(CreateApiKeyDto dto, CancellationToken cancellationToken)
    {
        var name = dto.Name.Trim();
        if (name.Length < 3 || dto.RateLimitPerMinute is < 1 or > 600)
        {
            return Problem("Provide a key name and a quota between 1 and 600 requests per minute.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (InputText.ContainsNull(name))
        {
            return Problem("Key name contains invalid characters.", statusCode: StatusCodes.Status400BadRequest);
        }

        var secret = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        var key = new ApiKey
        {
            OwnerId = User.GetUserId()!.Value, Name = name, KeyHash = ApiKeyAuthenticationHandler.Hash(secret),
            RateLimitPerMinute = dto.RateLimitPerMinute, CreatedAtUtc = DateTime.UtcNow
        };
        database.ApiKeys.Add(key);
        await database.SaveChangesAsync(cancellationToken);
        Response.Headers.CacheControl = "no-store";
        return StatusCode(StatusCodes.Status201Created,
            new CreatedApiKeyDto(new ApiKeySummaryDto(key.Id, key.Name, key.IsActive, key.RateLimitPerMinute, key.CreatedAtUtc), secret));
    }

    /// <summary>Revokes a key owned by the current user.</summary>
    [HttpDelete("{id:int}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Revoke(int id, CancellationToken cancellationToken)
    {
        var userId = User.GetUserId()!.Value;
        var count = await database.ApiKeys.Where(key => key.Id == id && key.OwnerId == userId)
            .ExecuteUpdateAsync(setters => setters.SetProperty(key => key.IsActive, false), cancellationToken);
        return count == 0 ? NotFound() : NoContent();
    }
}
