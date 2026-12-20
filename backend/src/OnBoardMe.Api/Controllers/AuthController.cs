using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using OnBoardMe.Api.Services;
using OnBoardMe.Core.Common;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;
using OnBoardMe.Core.Interfaces;

namespace OnBoardMe.Api.Controllers;

/// <summary>
/// Web API controller managing user registration, authentication, and session identity.
/// </summary>
[ApiController]
[Route("api/[controller]")]
public class AuthController : ControllerBase
{
    private readonly IUnitOfWork _unitOfWork;
    private readonly IPasswordHasher _passwordHasher;
    private readonly IJwtTokenService _jwtTokenService;
    private readonly ILogger<AuthController> _logger;

    public AuthController(
        IUnitOfWork unitOfWork,
        IPasswordHasher passwordHasher,
        IJwtTokenService jwtTokenService,
        ILogger<AuthController> logger)
    {
        _unitOfWork = unitOfWork;
        _passwordHasher = passwordHasher;
        _jwtTokenService = jwtTokenService;
        _logger = logger;
    }

    /// <summary>
    /// Registers a new user account and returns an authenticated session token.
    /// </summary>
    [HttpPost("register")]
    [EnableRateLimiting("auth")]
    [ProducesResponseType(typeof(AuthResponseDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Register([FromBody] RegisterRequestDto dto, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(dto.Username) || dto.Username.Trim().Length < 3)
        {
            return Problem("Username must be at least 3 characters long.", statusCode: StatusCodes.Status400BadRequest);
        }

        if (string.IsNullOrWhiteSpace(dto.Email) || !IsValidEmail(dto.Email.Trim()))
        {
            return Problem("A valid email address is required.", statusCode: StatusCodes.Status400BadRequest);
        }

        if (string.IsNullOrWhiteSpace(dto.Password) || dto.Password.Length < 12)
        {
            return Problem("Password must be at least 12 characters long.", statusCode: StatusCodes.Status400BadRequest);
        }

        if (InputText.ContainsNull(dto.Username) || InputText.ContainsNull(dto.Email) || InputText.ContainsNull(dto.Password))
        {
            return Problem("Input contains invalid characters.", statusCode: StatusCodes.Status400BadRequest);
        }

        var normalizedEmail = dto.Email.Trim().ToLowerInvariant();
        var normalizedUsername = dto.Username.Trim();

        if (await _unitOfWork.Users.ExistsByEmailAsync(normalizedEmail, cancellationToken))
        {
            return Problem("An account with this email address already exists.", statusCode: StatusCodes.Status409Conflict);
        }

        if (await _unitOfWork.Users.ExistsByUsernameAsync(normalizedUsername, cancellationToken))
        {
            return Problem("Username is already taken by another user.", statusCode: StatusCodes.Status409Conflict);
        }

        var user = new User
        {
            Username = normalizedUsername,
            Email = normalizedEmail,
            PasswordHash = _passwordHasher.HashPassword(dto.Password),
            Role = UserRole.Member,
            IsOnline = false,
            CreatedAtUtc = DateTime.UtcNow
        };

        await _unitOfWork.Users.AddAsync(user, cancellationToken);
        try
        {
            await _unitOfWork.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException exception) when (exception.InnerException is PostgresException
               { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_users_Email" or "IX_users_Username" })
        {
            return Problem("An account with this email address or username already exists.",
                statusCode: StatusCodes.Status409Conflict);
        }

        var token = _jwtTokenService.GenerateToken(user);
        var response = new AuthResponseDto(
            token,
            user.Id,
            user.Username,
            user.Email,
            user.Role,
            FileUploads.DisplayAvatar(user.AvatarUrl)
        );

        _logger.LogInformation("New user registered: {Username} (ID: {UserId}, Role: {Role})", user.Username, user.Id, user.Role);
        return StatusCode(StatusCodes.Status201Created, response);
    }

    /// <summary>
    /// Authenticates a user with email and password and returns a JWT access token.
    /// </summary>
    [HttpPost("login")]
    [EnableRateLimiting("auth")]
    [ProducesResponseType(typeof(AuthResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> Login([FromBody] LoginRequestDto dto, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(dto.Email) || string.IsNullOrWhiteSpace(dto.Password))
        {
            return Problem("Email and password are required.", statusCode: StatusCodes.Status400BadRequest);
        }

        if (InputText.ContainsNull(dto.Email) || InputText.ContainsNull(dto.Password))
        {
            return Problem("Input contains invalid characters.", statusCode: StatusCodes.Status400BadRequest);
        }

        var user = await _unitOfWork.Users.GetByEmailAsync(dto.Email.Trim(), cancellationToken);
        if (user is null || !_passwordHasher.VerifyPassword(dto.Password, user.PasswordHash))
        {
            return Problem("Invalid email or password.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var token = _jwtTokenService.GenerateToken(user);
        var response = new AuthResponseDto(
            token,
            user.Id,
            user.Username,
            user.Email,
            user.Role,
            FileUploads.DisplayAvatar(user.AvatarUrl)
        );

        _logger.LogInformation("User logged in successfully: {Username} (ID: {UserId})", user.Username, user.Id);
        return Ok(response);
    }

    /// <summary>
    /// Retrieves the profile details of the currently authenticated user.
    /// </summary>
    [Authorize]
    [HttpGet("me")]
    [ProducesResponseType(typeof(CurrentUserDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetCurrentUser(CancellationToken cancellationToken)
    {
        var userIdClaim = User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
        if (!int.TryParse(userIdClaim, out var userId))
        {
            return Problem("Invalid user identity in token.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var user = await _unitOfWork.Users.GetByIdAsync(userId, cancellationToken);
        if (user is null)
        {
            return Problem("User not found.", statusCode: StatusCodes.Status404NotFound);
        }

        var response = new CurrentUserDto(
            user.Id,
            user.Username,
            user.Email,
            user.Role,
            FileUploads.DisplayAvatar(user.AvatarUrl),
            user.IsOnline,
            user.CreatedAtUtc
        );

        return Ok(response);
    }

    private static bool IsValidEmail(string email) =>
        email.Length <= 256 &&
        System.Text.RegularExpressions.Regex.IsMatch(email, @"^[^\s@]+@[^\s@]+\.[^\s@]+$");
}
