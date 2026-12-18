using OnBoardMe.Core.Entities;

namespace OnBoardMe.Core.Interfaces;

/// <summary>
/// Service interface for generating signed JSON Web Tokens (JWT) for authenticated users.
/// </summary>
public interface IJwtTokenService
{
    /// <summary>
    /// Generates a signed JWT access token containing standard identity and role claims.
    /// </summary>
    string GenerateToken(User user);
}

