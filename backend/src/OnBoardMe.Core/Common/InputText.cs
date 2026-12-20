namespace OnBoardMe.Core.Common;

/// <summary>
/// Shared input checks for text that is persisted to PostgreSQL.
/// PostgreSQL text columns reject NUL (0x00) bytes, which would otherwise surface as a 500.
/// </summary>
public static class InputText
{
    public static bool ContainsNull(string? value) => value is not null && value.Contains('\0');
}
