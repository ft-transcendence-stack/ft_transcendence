namespace OnBoardMe.Core.Interfaces;

/// <summary>
/// Service interface for securely hashing and verifying passwords.
/// </summary>
public interface IPasswordHasher
{
    /// <summary>
    /// Computes a salted cryptographic hash of the plaintext password.
    /// </summary>
    string HashPassword(string password);

    /// <summary>
    /// Verifies that a plaintext password matches the stored salted hash.
    /// </summary>
    bool VerifyPassword(string password, string passwordHash);
}

