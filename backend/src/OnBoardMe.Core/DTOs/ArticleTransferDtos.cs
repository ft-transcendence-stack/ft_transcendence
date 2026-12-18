using OnBoardMe.Core.Enums;

namespace OnBoardMe.Core.DTOs;

/// <summary>Portable article content. Import creates articles owned by the importing administrator.</summary>
public sealed record ArticleTransferDto(string Title, string Content, string Category, List<string>? Tags, ArticleStatus Status);

public sealed record ArticleImportResult(int ImportedCount, bool AlreadyImported);
