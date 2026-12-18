using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Configuration;
using OnBoardMe.Api.Services;

namespace OnBoardMe.UnitTests;

public class JwtSigningSettingsTests
{
    [Theory]
    [InlineData(null)]
    [InlineData("too short")]
    [InlineData("ReplaceThisWithATwentyFourByteSecretString!")]
    public void RejectsMissingOrUnsafeEnvironmentSecrets(string? secret)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["JWT_SECRET_KEY"] = secret,
            ["JwtSettings:Issuer"] = "unit-tests",
            ["JwtSettings:Audience"] = "unit-tests-client"
        }).Build();

        Assert.Throws<InvalidOperationException>(() => JwtSigningSettings.FromConfiguration(config));
    }

    [Fact]
    public void UsesTheEnvironmentSecretAndConfiguredTokenScope()
    {
        var secret = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["JWT_SECRET_KEY"] = secret,
            ["JwtSettings:SecretKey"] = "ignored in favor of JWT_SECRET_KEY",
            ["JwtSettings:Issuer"] = "unit-tests",
            ["JwtSettings:Audience"] = "unit-tests-client"
        }).Build();

        var settings = JwtSigningSettings.FromConfiguration(config);

        Assert.Equal(Encoding.UTF8.GetBytes(secret), settings.SigningKey.Key);
        Assert.Equal("unit-tests", settings.Issuer);
        Assert.Equal("unit-tests-client", settings.Audience);
    }
}
