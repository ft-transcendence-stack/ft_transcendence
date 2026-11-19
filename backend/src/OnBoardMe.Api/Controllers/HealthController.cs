using Microsoft.AspNetCore.Mvc;

namespace OnBoardMe.Api.Controllers;

/// <summary>
/// Health check endpoint to verify backend service readiness and Docker container health.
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

    [HttpGet]
    public IActionResult Get()
    {
        return Ok(new
        {
            status = "Healthy",
            timestamp = DateTime.UtcNow,
            environment = _environment.EnvironmentName,
            version = "1.0.0"
        });
    }
}

