using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Microsoft.IdentityModel.Tokens;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Interfaces;

namespace OnBoardMe.Api.Services;

/// <summary>
/// Service responsible for issuing cryptographically signed JWT access tokens.
/// </summary>
public class JwtTokenService : IJwtTokenService
{
    private readonly JwtSigningSettings _settings;

    public JwtTokenService(JwtSigningSettings settings)
    {
        _settings = settings;
    }

    public string GenerateToken(User user)
    {
        var credentials = new SigningCredentials(_settings.SigningKey, SecurityAlgorithms.HmacSha256);

        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new(ClaimTypes.Name, user.Username),
            new(ClaimTypes.Email, user.Email),
            new(ClaimTypes.Role, user.Role.ToString())
        };

        var tokenDescriptor = new SecurityTokenDescriptor
        {
            Subject = new ClaimsIdentity(claims),
            Issuer = _settings.Issuer,
            Audience = _settings.Audience,
            Expires = DateTime.UtcNow.AddHours(1),
            SigningCredentials = credentials
        };

        var tokenHandler = new JwtSecurityTokenHandler();
        var token = tokenHandler.CreateToken(tokenDescriptor);

        return tokenHandler.WriteToken(token);
    }
}

