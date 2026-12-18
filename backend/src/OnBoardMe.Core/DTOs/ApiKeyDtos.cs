using System.ComponentModel.DataAnnotations;

namespace OnBoardMe.Core.DTOs;

public sealed record CreateApiKeyDto(
    [Required, MinLength(3), MaxLength(100)] string Name,
    [Range(1, 600)] int RateLimitPerMinute = 60);

public sealed record ApiKeySummaryDto(int Id, string Name, bool IsActive, int RateLimitPerMinute, DateTime CreatedAtUtc);

public sealed record CreatedApiKeyDto(ApiKeySummaryDto Metadata, string Key);

public sealed record PublicArticleDto(int Id, string Title, string Content, string Category, IReadOnlyList<string> Tags);

public sealed record PublicTagDto(int Id, string Name, string Slug);
