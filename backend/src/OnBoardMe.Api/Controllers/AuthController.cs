using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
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
    [ProducesResponseType(typeof(AuthResponseDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Register([FromBody] RegisterRequestDto dto, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(dto.Username) || dto.Username.Trim().Length < 3)
        {
            return BadRequest(new { message = "Username must be at least 3 characters long." });
        }

        if (string.IsNullOrWhiteSpace(dto.Email) || !dto.Email.Contains('@'))
        {
            return BadRequest(new { message = "A valid email address is required." });
        }

        if (string.IsNullOrWhiteSpace(dto.Password) || dto.Password.Length < 6)
        {
            return BadRequest(new { message = "Password must be at least 6 characters long." });
        }

        var normalizedEmail = dto.Email.Trim().ToLower();
        var normalizedUsername = dto.Username.Trim();

        if (await _unitOfWork.Users.ExistsByEmailAsync(normalizedEmail, cancellationToken))
        {
            return Conflict(new { message = "An account with this email address already exists." });
        }

        if (await _unitOfWork.Users.ExistsByUsernameAsync(normalizedUsername, cancellationToken))
        {
            return Conflict(new { message = "Username is already taken by another user." });
        }

        // Grant Admin role to the first registered user; subsequent users default to Member
        var totalUsers = await _unitOfWork.Users.CountAsync(cancellationToken);
        var role = totalUsers == 0 ? UserRole.Admin : UserRole.Member;

        var user = new User
        {
            Username = normalizedUsername,
            Email = normalizedEmail,
            PasswordHash = _passwordHasher.HashPassword(dto.Password),
            Role = role,
            IsOnline = false,
            CreatedAtUtc = DateTime.UtcNow
        };

        await _unitOfWork.Users.AddAsync(user, cancellationToken);
        await _unitOfWork.SaveChangesAsync(cancellationToken);

        var token = _jwtTokenService.GenerateToken(user);
        var response = new AuthResponseDto(
            token,
            user.Id,
            user.Username,
            user.Email,
            user.Role,
            user.AvatarUrl
        );

        _logger.LogInformation("New user registered: {Username} (ID: {UserId}, Role: {Role})", user.Username, user.Id, user.Role);
        return StatusCode(StatusCodes.Status201Created, response);
    }

    /// <summary>
    /// Authenticates a user with email and password and returns a JWT access token.
    /// </summary>
    [HttpPost("login")]
    [ProducesResponseType(typeof(AuthResponseDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> Login([FromBody] LoginRequestDto dto, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(dto.Email) || string.IsNullOrWhiteSpace(dto.Password))
        {
            return BadRequest(new { message = "Email and password are required." });
        }

        var user = await _unitOfWork.Users.GetByEmailAsync(dto.Email.Trim(), cancellationToken);
        if (user is null || !_passwordHasher.VerifyPassword(dto.Password, user.PasswordHash))
        {
            return Unauthorized(new { message = "Invalid email or password." });
        }

        var token = _jwtTokenService.GenerateToken(user);
        var response = new AuthResponseDto(
            token,
            user.Id,
            user.Username,
            user.Email,
            user.Role,
            user.AvatarUrl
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
            return Unauthorized(new { message = "Invalid user identity in token." });
        }

        var user = await _unitOfWork.Users.GetByIdAsync(userId, cancellationToken);
        if (user is null)
        {
            return NotFound(new { message = "User not found." });
        }

        var response = new CurrentUserDto(
            user.Id,
            user.Username,
            user.Email,
            user.Role,
            user.AvatarUrl,
            user.IsOnline,
            user.CreatedAtUtc
        );

        return Ok(response);
    }
}

