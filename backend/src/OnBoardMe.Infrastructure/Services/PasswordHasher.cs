using System.Security.Cryptography;
using OnBoardMe.Core.Interfaces;

namespace OnBoardMe.Infrastructure.Services;

/// <summary>
/// Secure PBKDF2 with HMAC-SHA256 password hashing service.
/// Stores iteration count, salt, and hash separated by a delimiter for future algorithm upgrades.
/// </summary>
public class PasswordHasher : IPasswordHasher
{
    private const int SaltSize = 16; // 128-bit salt
    private const int HashSize = 32; // 256-bit subkey
    private const int Iterations = 600_000;
    private static readonly HashAlgorithmName Algorithm = HashAlgorithmName.SHA256;

    public string HashPassword(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(SaltSize);
        var hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, Iterations, Algorithm, HashSize);

        return $"{Iterations}.{Convert.ToBase64String(salt)}.{Convert.ToBase64String(hash)}";
    }

    public bool VerifyPassword(string password, string passwordHash)
    {
        var parts = passwordHash.Split('.');
        if (parts.Length != 3)
        {
            return false;
        }

        if (!int.TryParse(parts[0], out var iterations) || iterations is < 100_000 or > Iterations)
        {
            return false;
        }

        Span<byte> salt = stackalloc byte[SaltSize];
        Span<byte> expectedHash = stackalloc byte[HashSize];
        if (!Convert.TryFromBase64String(parts[1], salt, out var saltLength) || saltLength != SaltSize ||
            !Convert.TryFromBase64String(parts[2], expectedHash, out var hashLength) || hashLength != HashSize)
        {
            return false;
        }

        var actualHash = Rfc2898DeriveBytes.Pbkdf2(password, salt, iterations, Algorithm, HashSize);
        return CryptographicOperations.FixedTimeEquals(actualHash, expectedHash);
    }
}

