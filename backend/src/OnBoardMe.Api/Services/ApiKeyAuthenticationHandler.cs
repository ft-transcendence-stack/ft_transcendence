using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Api.Services;

public sealed class ApiKeyAuthenticationHandler(
    IOptionsMonitor<AuthenticationSchemeOptions> options,
    ILoggerFactory logger,
    UrlEncoder encoder,
    OnBoardMeDbContext database) : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string SchemeName = "ApiKey";
    public const string HeaderName = "X-API-Key";
    public const string KeyIdClaim = "onboardme:key-id";
    public const string RateLimitClaim = "onboardme:key-quota";

    public static string Hash(string key) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key)));

    protected override async Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (!Request.Headers.TryGetValue(HeaderName, out var values))
        {
            return AuthenticateResult.NoResult();
        }

        if (values.Count != 1 || values[0] is not { Length: 64 } rawKey || !rawKey.All(Uri.IsHexDigit))
        {
            return AuthenticateResult.Fail("Invalid API key.");
        }

        var hash = Hash(rawKey);
        var key = await database.ApiKeys.AsNoTracking().Where(item => item.IsActive && item.KeyHash == hash)
            .Select(item => new { item.Id, item.OwnerId, item.Owner!.Role, item.RateLimitPerMinute })
            .SingleOrDefaultAsync(Context.RequestAborted);
        if (key is null)
        {
            return AuthenticateResult.Fail("Invalid API key.");
        }

        var claims = new[]
        {
            new Claim(ClaimTypes.NameIdentifier, key.OwnerId.ToString(CultureInfo.InvariantCulture)),
            new Claim(ClaimTypes.Role, key.Role.ToString()),
            new Claim(KeyIdClaim, key.Id.ToString(CultureInfo.InvariantCulture)),
            new Claim(RateLimitClaim, key.RateLimitPerMinute.ToString(CultureInfo.InvariantCulture))
        };
        var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, SchemeName));
        return AuthenticateResult.Success(new AuthenticationTicket(principal, SchemeName));
    }

    protected override Task HandleChallengeAsync(AuthenticationProperties properties)
    {
        Response.Headers.WWWAuthenticate = SchemeName;
        return base.HandleChallengeAsync(properties);
    }
}
