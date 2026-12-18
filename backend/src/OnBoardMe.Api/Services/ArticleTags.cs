using Microsoft.EntityFrameworkCore;
using OnBoardMe.Core.Entities;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Api.Services;

public sealed class ArticleTags(OnBoardMeDbContext database)
{
    private readonly Dictionary<string, Tag> _resolved = new(StringComparer.Ordinal);

    public static Dictionary<string, string>? Normalize(List<string>? names)
    {
        if (names is { Count: > 20 })
        {
            return null;
        }

        var tags = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var rawName in names ?? [])
        {
            var name = rawName?.Trim();
            if (string.IsNullOrEmpty(name) || name.Length > 50 || name.Contains('\0'))
            {
                return null;
            }

            tags.TryAdd(name.ToLowerInvariant().Replace(' ', '-'), name);
        }

        return tags;
    }

    public async Task SetAsync(Article article, Dictionary<string, string> tags, CancellationToken cancellationToken)
    {
        foreach (var link in article.ArticleTags.Where(link => !tags.ContainsKey(link.Tag!.Slug)).ToArray())
        {
            article.ArticleTags.Remove(link);
        }

        var retained = article.ArticleTags.Select(link => link.Tag!.Slug).ToHashSet(StringComparer.Ordinal);
        var additions = tags.Where(tag => !retained.Contains(tag.Key)).ToArray();
        await EnsureAsync(additions, cancellationToken);
        foreach (var (slug, _) in additions)
        {
            article.ArticleTags.Add(new ArticleTag
            {
                Article = article, Tag = _resolved[slug], CreatedAtUtc = DateTime.UtcNow
            });
        }
    }

    public async Task EnsureAsync(IEnumerable<KeyValuePair<string, string>> tags, CancellationToken cancellationToken)
    {
        foreach (var (slug, name) in tags.OrderBy(tag => tag.Key, StringComparer.Ordinal))
        {
            if (_resolved.ContainsKey(slug))
            {
                continue;
            }
            // Concurrent writers may add the same tag. Reuse the winning row inside the transaction.
            await database.Database.ExecuteSqlInterpolatedAsync(
                $"""
                INSERT INTO tags ("Name", "Slug", "CreatedAtUtc")
                VALUES ({name}, {slug}, {DateTime.UtcNow})
                ON CONFLICT ("Slug") DO NOTHING
                """, cancellationToken);
            var tag = await database.Tags.SingleAsync(existing => existing.Slug == slug, cancellationToken);
            _resolved.Add(slug, tag);
        }
    }
}
