using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.VisualBasic.FileIO;
using OnBoardMe.Api.Extensions;
using OnBoardMe.Api.Services;
using OnBoardMe.Core.Common;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Entities;
using OnBoardMe.Core.Enums;
using OnBoardMe.Infrastructure.Data;

namespace OnBoardMe.Api.Controllers;

/// <summary>Imports and exports knowledge-base articles in JSON or CSV.</summary>
[ApiController]
[Authorize(Roles = AppRoles.Admin)]
[Route("api/data/articles")]
public sealed class ArticleTransferController(OnBoardMeDbContext database, ArticleTags articleTags) : ControllerBase
{
    private const int MaxRows = 250;
    private const int MaxUpload = 5 * 1024 * 1024;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private static readonly string[] CsvColumns = ["Title", "Content", "Category", "Tags", "Status"];

    /// <summary>Exports a page of up to 250 articles, including drafts and archives.</summary>
    [HttpGet("export")]
    [ProducesResponseType(typeof(FileResult), StatusCodes.Status200OK, "application/json", "text/csv")]
    public async Task<IActionResult> Export(
        string format = "json", int afterId = 0, int pageSize = MaxRows, CancellationToken cancellationToken = default)
    {
        if (format is not ("json" or "csv") || afterId < 0 || pageSize is < 1 or > MaxRows)
        {
            return Problem("Choose json or csv, a non-negative afterId, and a pageSize from 1 to 250.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var articles = await database.Articles.AsNoTracking().Where(article => article.Id > afterId)
            .OrderBy(article => article.Id).Take(pageSize + 1)
            .Select(article => new
            {
                article.Id,
                Data = new ArticleTransferDto(
                    article.Title, article.Content, article.CategoryEntity != null ? article.CategoryEntity.Name : article.Category,
                    article.ArticleTags.OrderBy(link => link.TagId).Select(link => link.Tag!.Name).ToList(),
                    article.Status)
            }).ToListAsync(cancellationToken);
        var data = articles.Take(pageSize).Select(article => article.Data).ToArray();
        if (articles.Count > pageSize)
        {
            Response.Headers["X-Next-After-Id"] = articles[pageSize - 1].Id.ToString(System.Globalization.CultureInfo.InvariantCulture);
        }

        return format == "json"
            ? File(JsonSerializer.SerializeToUtf8Bytes(data, JsonOptions), "application/json", "articles.json")
            : File(EncodeCsv(data), "text/csv; charset=utf-8", "articles.csv");
    }

    /// <summary>Validates the entire file and imports up to 250 articles in a single transaction.</summary>
    [HttpPost("import")]
    [EnableRateLimiting("uploads")]
    [RequestSizeLimit(MaxUpload + 64 * 1024)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxUpload + 64 * 1024)]
    [ProducesResponseType(typeof(ArticleImportResult), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status413PayloadTooLarge)]
    public async Task<IActionResult> Import(IFormFile file, CancellationToken cancellationToken)
    {
        var extension = Path.GetExtension(file.FileName).ToLowerInvariant();
        if (file.Length < 1 || file.Length > MaxUpload || extension is not (".json" or ".csv"))
        {
            return Problem("Upload a JSON or CSV file no larger than 5 MiB.", statusCode: StatusCodes.Status400BadRequest);
        }

        List<ArticleTransferDto?>? rows;
        try
        {
            await using var input = file.OpenReadStream();
            rows = extension == ".json"
                ? await JsonSerializer.DeserializeAsync<List<ArticleTransferDto?>>(input, JsonOptions, cancellationToken)
                : ReadCsv(input);
        }
        catch (Exception exception) when (exception is JsonException or MalformedLineException or DecoderFallbackException or FormatException)
        {
            return Problem("The file does not match the article export format.", statusCode: StatusCodes.Status400BadRequest);
        }

        if (rows is not { Count: > 0 and <= MaxRows })
        {
            return Problem($"The file must contain between 1 and {MaxRows} articles.", statusCode: StatusCodes.Status400BadRequest);
        }

        var prepared = new List<(Article Article, Dictionary<string, string> Tags)>();
        var userId = User.GetUserId()!.Value;
        for (var index = 0; index < rows.Count; index++)
        {
            var row = rows[index];
            var title = row?.Title?.Trim();
            var category = row?.Category?.Trim();
            var tags = ArticleTags.Normalize(row?.Tags);
            if (title is not { Length: >= 3 and <= 200 } || category is not { Length: >= 1 and <= 100 } ||
                row is null || string.IsNullOrWhiteSpace(row.Content) || row.Content.Length > 1_000_000 ||
                title.Contains('\0') || category.Contains('\0') || row.Content.Contains('\0') ||
                !Enum.IsDefined(row.Status) || tags is null)
            {
                ModelState.AddModelError($"rows[{index + 1}]", "Invalid title, content, category, tags, or status.");
                continue;
            }

            prepared.Add((new Article
            {
                Title = title, Content = row.Content, Category = category, Status = row.Status,
                AuthorId = userId, CreatedAtUtc = DateTime.UtcNow
            }, tags));
        }

        if (!ModelState.IsValid)
        {
            return ValidationProblem(ModelState);
        }

        var digest = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(rows, JsonOptions)));
        await using var transaction = await database.Database.BeginTransactionAsync(cancellationToken);
        var claimed = await database.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO article_imports ("UserId", "Digest", "ArticleCount")
            VALUES ({userId}, {digest}, {prepared.Count})
            ON CONFLICT ("UserId", "Digest") DO NOTHING
            """, cancellationToken);
        if (claimed == 0)
        {
            return Ok(new ArticleImportResult(prepared.Count, true));
        }

        var categories = await database.Categories.AsNoTracking().Select(category => new { category.Name, category.Id })
            .ToDictionaryAsync(category => category.Name, category => category.Id, cancellationToken);
        await articleTags.EnsureAsync(prepared.SelectMany(item => item.Tags), cancellationToken);
        foreach (var (article, tags) in prepared)
        {
            if (categories.TryGetValue(article.Category, out var categoryId))
            {
                article.CategoryId = categoryId;
            }
            await articleTags.SetAsync(article, tags, cancellationToken);
            database.Articles.Add(article);
        }

        await database.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return Ok(new ArticleImportResult(prepared.Count, false));
    }

    private static List<ArticleTransferDto?> ReadCsv(Stream input)
    {
        using var parser = new TextFieldParser(input, new UTF8Encoding(false, true), detectEncoding: false);
        parser.SetDelimiters(",");
        parser.TrimWhiteSpace = false;
        var header = parser.ReadFields();
        if (header is null || !header.SequenceEqual(CsvColumns, StringComparer.OrdinalIgnoreCase))
        {
            throw new FormatException("Invalid CSV header.");
        }

        var rows = new List<ArticleTransferDto?>();
        while (!parser.EndOfData && rows.Count <= MaxRows)
        {
            var fields = parser.ReadFields();
            if (fields is not { Length: 5 } || !Enum.TryParse<ArticleStatus>(fields[4], true, out var status))
            {
                throw new FormatException("Invalid CSV row.");
            }

            rows.Add(new ArticleTransferDto(
                UnescapeCsv(fields[0]), UnescapeCsv(fields[1]), UnescapeCsv(fields[2]),
                JsonSerializer.Deserialize<List<string>>(fields[3]), status));
        }

        return rows;
    }

    private static byte[] EncodeCsv(IEnumerable<ArticleTransferDto> articles)
    {
        var csv = new StringBuilder().AppendLine(string.Join(',', CsvColumns));
        foreach (var article in articles)
        {
            csv.AppendLine(string.Join(',', EscapeCsv(article.Title), EscapeCsv(article.Content), EscapeCsv(article.Category),
                EscapeCsv(JsonSerializer.Serialize(article.Tags)), EscapeCsv(article.Status.ToString())));
        }

        return Encoding.UTF8.GetBytes(csv.ToString());
    }

    private static string EscapeCsv(string field)
    {
        var prefix = NeedsCsvEscape(field) ? "'" : string.Empty;
        return $"\"{prefix}{field.Replace("\"", "\"\"")}\"";
    }

    private static string UnescapeCsv(string field) =>
        field.StartsWith('\'') && NeedsCsvEscape(field[1..]) ? field[1..] : field;

    private static bool NeedsCsvEscape(string field) =>
        field.StartsWith('\'') || (field.Length > 0 && field[0] is '\t' or '\r' or '\n') ||
        field.TrimStart().FirstOrDefault() is '=' or '+' or '-' or '@';
}
