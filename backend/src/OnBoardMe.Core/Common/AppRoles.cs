namespace OnBoardMe.Core.Common;

/// <summary>
/// Application role constants for authorization and role-based access control (RBAC).
/// </summary>
public static class AppRoles
{
    public const string Admin = "Admin";
    public const string Moderator = "Moderator";
    public const string Member = "Member";

    public const string AdminOrMember = "Admin,Member";
    public const string AdminOrModerator = "Admin,Moderator";
}

