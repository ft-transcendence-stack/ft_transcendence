using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.OpenApi;
using OnBoardMe.Api.Services;
using Swashbuckle.AspNetCore.SwaggerGen;

namespace OnBoardMe.Api.OpenApi;

public class ApiContractOperationFilter : IOperationFilter
{
    public void Apply(OpenApiOperation operation, OperationFilterContext context)
    {
        var metadata = context.ApiDescription.ActionDescriptor.EndpointMetadata;
        var authorization = metadata.OfType<IAuthorizeData>().ToArray();
        if (authorization.Length > 0 && !metadata.OfType<IAllowAnonymous>().Any())
        {
            var scheme = authorization.Any(rule => rule.AuthenticationSchemes == ApiKeyAuthenticationHandler.SchemeName)
                ? ApiKeyAuthenticationHandler.SchemeName
                : "Bearer";
            operation.Security =
            [
                new OpenApiSecurityRequirement
                {
                    [new OpenApiSecuritySchemeReference(scheme, context.Document)] = []
                }
            ];

            AddResponse(operation, StatusCodes.Status401Unauthorized);
            if (authorization.Any(rule => rule.Roles is not null || rule.Policy is not null))
            {
                AddResponse(operation, StatusCodes.Status403Forbidden);
            }
        }

        if (context.ApiDescription.ParameterDescriptions.Count > 0)
        {
            AddResponse(operation, StatusCodes.Status400BadRequest);
        }

        if (operation.RequestBody is not null)
        {
            AddResponse(operation, StatusCodes.Status415UnsupportedMediaType);
        }

        if (metadata.OfType<EnableRateLimitingAttribute>().Any())
        {
            AddResponse(operation, StatusCodes.Status429TooManyRequests);
        }

        AddResponse(operation, StatusCodes.Status500InternalServerError);

        var schema = context.SchemaGenerator.GenerateSchema(typeof(ApiProblemDetails), context.SchemaRepository);
        foreach (var (code, response) in operation.Responses!)
        {
            if (!int.TryParse(code, out var status) || status < 400 || response is not OpenApiResponse error)
            {
                continue;
            }

            var example = new JsonObject
            {
                ["title"] = ReasonPhrases.GetReasonPhrase(status),
                ["status"] = status,
                ["traceId"] = "example-request-trace-id"
            };
            if (status == StatusCodes.Status400BadRequest)
            {
                example["title"] = "One or more validation errors occurred.";
                example["errors"] = new JsonObject
                {
                    ["field"] = new JsonArray(JsonValue.Create("A valid value is required."))
                };
            }

            error.Content = new Dictionary<string, OpenApiMediaType>
            {
                ["application/problem+json"] = new() { Schema = schema, Example = example }
            };
        }
    }

    private static void AddResponse(OpenApiOperation operation, int status)
    {
        operation.Responses!.TryAdd(status.ToString(), new OpenApiResponse
        {
            Description = ReasonPhrases.GetReasonPhrase(status)
        });
    }

    // Validation uses the same envelope, with an optional field-level errors map.
    private sealed class ApiProblemDetails : ProblemDetails
    {
        public string? TraceId { get; init; }
        public IDictionary<string, string[]>? Errors { get; init; }
    }
}
