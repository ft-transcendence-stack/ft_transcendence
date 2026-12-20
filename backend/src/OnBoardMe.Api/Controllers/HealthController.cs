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
        // Bound the readiness probe so a dead database can never hang the status page.
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromMilliseconds(1500));
        var connectTask = context.Database.CanConnectAsync(timeout.Token);
        var finished = await Task.WhenAny(
            connectTask,
            Task.Delay(TimeSpan.FromMilliseconds(1500), cancellationToken));
        if (finished != connectTask)
        {
            timeout.Cancel();
            _ = connectTask.ContinueWith(
                task => _ = task.Exception,
                CancellationToken.None,
                TaskContinuationOptions.OnlyOnFaulted,
                TaskScheduler.Default);
            return Problem("PostgreSQL is unavailable.", statusCode: StatusCodes.Status503ServiceUnavailable);
        }

        try
        {
            if (await connectTask)
            {
                return Get();
            }
        }
        catch (Exception)
        {
            // Any connection, timeout or cancellation failure maps to a 503 readiness response.
        }

        return Problem("PostgreSQL is unavailable.", statusCode: StatusCodes.Status503ServiceUnavailable);
    }
}

public record HealthResponse(string Status, DateTime Timestamp, string Environment, string Version);

