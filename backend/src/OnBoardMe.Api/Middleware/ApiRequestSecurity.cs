using Microsoft.AspNetCore.Mvc.Infrastructure;

namespace OnBoardMe.Api.Middleware;

public static class ApiRequestSecurity
{
    public static async Task CheckWebSocketOriginAsync(
        HttpContext context, RequestDelegate next, IReadOnlyCollection<string> allowedOrigins)
    {
        if (context.WebSockets.IsWebSocketRequest && context.Request.Headers.Origin is { Count: > 0 } origins)
        {
            var sameOrigin = $"{context.Request.Scheme}://{context.Request.Host}";
            if (origins.Count != 1 ||
                (!string.Equals(origins[0], sameOrigin, StringComparison.OrdinalIgnoreCase) &&
                 !allowedOrigins.Contains(origins[0]!, StringComparer.OrdinalIgnoreCase)))
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                await WriteProblemAsync(context);
                return;
            }
        }

        await next(context);
    }

    public static Task WriteProblemAsync(HttpContext context)
    {
        var factory = context.RequestServices.GetRequiredService<ProblemDetailsFactory>();
        var problem = factory.CreateProblemDetails(context, context.Response.StatusCode);
        return context.Response.WriteAsJsonAsync(problem, options: null,
            contentType: "application/problem+json", cancellationToken: context.RequestAborted);
    }
}
