using System.Security.Cryptography;
using OnBoardMe.Infrastructure.Services;

namespace OnBoardMe.UnitTests;

public class PasswordHasherTests
{
    private const string TestPassword = "A unit-test passphrase";
    private readonly PasswordHasher _hasher = new();

    [Fact]
    public void HashesAreSaltedAndVerifyTheCorrectPassword()
    {
        var first = _hasher.HashPassword(TestPassword);
        var second = _hasher.HashPassword(TestPassword);

        Assert.NotEqual(first, second);
        Assert.True(_hasher.VerifyPassword(TestPassword, first));
        Assert.True(_hasher.VerifyPassword(TestPassword, second));
        Assert.False(_hasher.VerifyPassword("Different password", first));
    }

    [Fact]
    public void VerifiesPasswordsStoredWithTheOriginalWorkFactor()
    {
        var salt = Enumerable.Range(0, 16).Select(number => (byte)number).ToArray();
        var subkey = Rfc2898DeriveBytes.Pbkdf2(TestPassword, salt, 100_000, HashAlgorithmName.SHA256, 32);
        var legacyHash = $"100000.{Convert.ToBase64String(salt)}.{Convert.ToBase64String(subkey)}";

        Assert.True(_hasher.VerifyPassword(TestPassword, legacyHash));
        Assert.False(_hasher.VerifyPassword("Different password", legacyHash));
    }

    [Theory]
    [InlineData("")]
    [InlineData("not-a-hash")]
    [InlineData("99999.AA==.AA==")]
    [InlineData("600001.AA==.AA==")]
    [InlineData("600000.invalid base64.invalid base64")]
    public void RejectsMalformedStoredHashes(string storedHash)
    {
        Assert.False(_hasher.VerifyPassword(TestPassword, storedHash));
    }
}
