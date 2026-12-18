using System.ComponentModel.DataAnnotations;
using System.Reflection;
using System.Text.Json;
using Microsoft.OpenApi;
using Swashbuckle.AspNetCore.SwaggerGen;

namespace OnBoardMe.Api.OpenApi;

/// <summary>Copies MVC validation on positional DTO parameters to their JSON properties.</summary>
public class RecordValidationSchemaFilter : ISchemaFilter
{
    public void Apply(IOpenApiSchema schema, SchemaFilterContext context)
    {
        if (schema is not OpenApiSchema { Properties: not null } objectSchema)
        {
            return;
        }

        var constructors = context.Type.GetConstructors();
        if (constructors.Length != 1)
        {
            return;
        }

        foreach (var parameter in constructors[0].GetParameters())
        {
            if (parameter.ParameterType != typeof(string) || parameter.Name is null)
            {
                continue;
            }

            var name = JsonNamingPolicy.CamelCase.ConvertName(parameter.Name);
            if (!objectSchema.Properties.TryGetValue(name, out var property) || property is not OpenApiSchema field)
            {
                continue;
            }

            if (parameter.IsDefined(typeof(RequiredAttribute)))
            {
                objectSchema.Required ??= new SortedSet<string>(StringComparer.Ordinal);
                objectSchema.Required.Add(name);
            }

            field.MinLength = parameter.GetCustomAttribute<MinLengthAttribute>()?.Length ?? field.MinLength;
            field.MaxLength = parameter.GetCustomAttribute<MaxLengthAttribute>()?.Length ?? field.MaxLength;
            if (parameter.IsDefined(typeof(EmailAddressAttribute)))
            {
                field.Format = "email";
            }
        }
    }
}
