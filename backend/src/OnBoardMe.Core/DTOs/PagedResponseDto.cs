namespace OnBoardMe.Core.DTOs;

/// <summary>
/// Generic paginated response wrapper delivering items along with pagination metadata.
/// </summary>
/// <typeparam name="T">Type of items in the page</typeparam>
public record PagedResponseDto<T>(
    IReadOnlyList<T> Items,
    int TotalCount,
    int Page,
    int PageSize,
    int TotalPages,
    bool HasPreviousPage,
    bool HasNextPage
)
{
    public static PagedResponseDto<T> Create(IReadOnlyList<T> items, int totalCount, int page, int pageSize)
    {
        var totalPages = pageSize > 0 ? (int)Math.Ceiling(totalCount / (double)pageSize) : 0;
        var hasPrevious = page > 1;
        var hasNext = page < totalPages;

        return new PagedResponseDto<T>(
            items,
            totalCount,
            page,
            pageSize,
            totalPages,
            hasPrevious,
            hasNext
        );
    }
}

