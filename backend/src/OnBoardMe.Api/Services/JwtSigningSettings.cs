using System.Text;
using Microsoft.IdentityModel.Tokens;

namespace OnBoardMe.Api.Services;

public sealed record JwtSigningSettings(SymmetricSecurityKey SigningKey, string Issuer, string Audience)
{
    public static JwtSigningSettings FromConfiguration(IConfiguration configuration)
    {
        var secret = configuration["JWT_SECRET_KEY"] ?? configuration["JwtSettings:SecretKey"];
        if (string.IsNullOrWhiteSpace(secret) || Encoding.UTF8.GetByteCount(secret) < 32 ||
            secret == "ReplaceThisWithATwentyFourByteSecretString!")
        {
            throw new InvalidOperationException("Configure JWT_SECRET_KEY with a random secret of at least 32 bytes.");
        }

        var issuer = configuration["JwtSettings:Issuer"];
        var audience = configuration["JwtSettings:Audience"];
        if (string.IsNullOrWhiteSpace(issuer) || string.IsNullOrWhiteSpace(audience))
        {
            throw new InvalidOperationException("Configure JwtSettings:Issuer and JwtSettings:Audience.");
        }

        return new JwtSigningSettings(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(secret)), issuer, audience);
    }
}
