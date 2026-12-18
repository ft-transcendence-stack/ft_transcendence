using Microsoft.AspNetCore.Mvc;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Api.Controllers;

/// <summary>
/// Reports API liveness and PostgreSQL readiness.
/// </summary>
[ApiController]
[Route("api/[controller]")]
public class HealthController : ControllerBase
{
    private readonly IHostEnvironment _environment;

    public HealthController(IHostEnvironment environment)
    {
        _environment = environment;
    }

    /// <summary>Reports whether the API process is responding.</summary>
    [HttpGet]
    [ProducesResponseType(typeof(HealthResponse), StatusCodes.Status200OK)]
    public IActionResult Get()
    {
        return Ok(new HealthResponse("Healthy", DateTime.UtcNow, _environment.EnvironmentName, "1.0.0"));
    }

    /// <summary>Reports whether the running API can connect to PostgreSQL.</summary>
    [HttpGet("ready")]
    [ProducesResponseType(typeof(HealthResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public async Task<IActionResult> GetReadiness(
        [FromServices] OnBoardMeDbContext context,
        CancellationToken cancellationToken)
    {
        if (!await context.Database.CanConnectAsync(cancellationToken))
        {
            return Problem("PostgreSQL is unavailable.", statusCode: StatusCodes.Status503ServiceUnavailable);
        }

        return Get();
    }
}

public record HealthResponse(string Status, DateTime Timestamp, string Environment, string Version);

