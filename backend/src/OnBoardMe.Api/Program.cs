using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi;
using OnBoardMe.Api.Extensions;
using OnBoardMe.Api.Hubs;
using OnBoardMe.Api.Middleware;
using OnBoardMe.Api.OpenApi;
using OnBoardMe.Api.Services;
using OnBoardMe.Core.Common;
using OnBoardMe.Core.Enums;
using OnBoardMe.Core.Interfaces;
using OnBoardMe.Infrastructure;
using OnBoardMe.Infrastructure.Data;

var builder = WebApplication.CreateBuilder(args);

builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    if (builder.Configuration["ReverseProxy:Address"] is { Length: > 0 } proxyAddress)
    {
        options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
        options.KnownIPNetworks.Clear();
        options.KnownProxies.Clear();
        options.KnownProxies.Add(IPAddress.Parse(proxyAddress));
    }
});

builder.Services.AddControllers();
builder.Services.AddProblemDetails(options =>
{
    options.CustomizeProblemDetails = context =>
    {
        context.ProblemDetails.Extensions["traceId"] = Activity.Current?.Id ?? context.HttpContext.TraceIdentifier;
    };
});

builder.Services.AddSignalR();
builder.Services.AddSingleton(PartitionedRateLimiter.Create<int, int>(userId =>
    RateLimitPartition.GetFixedWindowLimiter(userId, _ => new FixedWindowRateLimiterOptions
    {
        PermitLimit = 30,
        Window = TimeSpan.FromMinutes(1)
    })));
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.OnRejected = (context, _) =>
    {
        if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
        {
            context.HttpContext.Response.Headers.RetryAfter =
                Math.Ceiling(retryAfter.TotalSeconds).ToString(CultureInfo.InvariantCulture);
        }

        return ValueTask.CompletedTask;
    };
    options.AddPolicy("auth", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress,
        _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 30,
            Window = TimeSpan.FromMinutes(1)
        }));
    options.AddConcurrencyLimiter("uploads", settings => settings.PermitLimit = 4);
    options.AddPolicy("public-key", context =>
    {
        var key = context.User.FindFirst(ApiKeyAuthenticationHandler.KeyIdClaim)?.Value;
        var quota = context.User.FindFirst(ApiKeyAuthenticationHandler.RateLimitClaim)?.Value;
        if (key is null || !int.TryParse(quota, CultureInfo.InvariantCulture, out var requestsPerMinute))
        {
            return RateLimitPartition.GetNoLimiter(string.Empty);
        }

        return RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = Math.Clamp(requestsPerMinute, 1, 600),
            Window = TimeSpan.FromMinutes(1)
        });
    });
});

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
    options.SwaggerDoc("v1", new OpenApiInfo
    {
        Title = "OnBoardMe API",
        Version = "v1",
        Description = "Knowledge base and internal team onboarding platform API"
    });

    options.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme
    {
        Description = "JWT Authorization header using the Bearer scheme. Enter your JWT token.",
        Name = "Authorization",
        In = ParameterLocation.Header,
        Type = SecuritySchemeType.Http,
        Scheme = "Bearer",
        BearerFormat = "JWT"
    });
    options.AddSecurityDefinition(ApiKeyAuthenticationHandler.SchemeName, new OpenApiSecurityScheme
    {
        Description = "Public API key issued by POST /api/api-keys. Each key has an independent per-minute quota.",
        Name = ApiKeyAuthenticationHandler.HeaderName,
        In = ParameterLocation.Header,
        Type = SecuritySchemeType.ApiKey
    });

    options.IncludeXmlComments(typeof(Program).Assembly, includeControllerXmlComments: true);
    options.IncludeXmlComments(typeof(OnBoardMe.Core.DTOs.AuthResponseDto).Assembly);
    options.SupportNonNullableReferenceTypes();
    options.SchemaFilter<RecordValidationSchemaFilter>();
    options.OperationFilter<ApiContractOperationFilter>();
});

builder.Services.AddInfrastructure(builder.Configuration);

// Authentication, Real-Time Presence & Chat Services
builder.Services.AddScoped<IJwtTokenService, JwtTokenService>();
builder.Services.AddSingleton<IPresenceTracker, PresenceTracker>();
builder.Services.AddScoped<PresenceService>();
builder.Services.AddScoped<ChatDispatchService>();
builder.Services.AddScoped<ArticleCommentEvents>();
builder.Services.AddScoped<ArticleTags>();
builder.Services.AddHostedService<NotificationService>();

var jwtSettings = JwtSigningSettings.FromConfiguration(builder.Configuration);
builder.Services.AddSingleton(jwtSettings);

builder.Services.AddAuthentication(options =>
{
    options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
    options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
})
.AddJwtBearer(options =>
{
    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuerSigningKey = true,
        IssuerSigningKey = jwtSettings.SigningKey,
        ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
        ValidateIssuer = true,
        ValidIssuer = jwtSettings.Issuer,
        ValidateAudience = true,
        ValidAudience = jwtSettings.Audience,
        ValidateLifetime = true,
        ClockSkew = TimeSpan.FromSeconds(30)
    };

    // Support receiving JWT token from query string for SignalR WebSocket connections
    options.Events = new JwtBearerEvents
    {
        OnMessageReceived = context =>
        {
            var accessToken = context.Request.Query["access_token"];
            var path = context.HttpContext.Request.Path;
            if (!string.IsNullOrEmpty(accessToken) && (path == "/hub/chat" || path == "/hub/notifications"))
            {
                context.Token = accessToken;
            }
            return Task.CompletedTask;
        },
        OnTokenValidated = async context =>
        {
            var principal = context.Principal;
            if (principal?.GetUserId() is not int userId)
            {
                context.Fail("The token has no valid user identity.");
                return;
            }

            var database = context.HttpContext.RequestServices.GetRequiredService<OnBoardMeDbContext>();
            var role = await database.Users.Where(user => user.Id == userId)
                .Select(user => (UserRole?)user.Role)
                .SingleOrDefaultAsync(context.HttpContext.RequestAborted);
            if (!role.HasValue || !principal.IsInRole(role.Value.ToString()))
            {
                context.Fail("The user or role has changed. Sign in again.");
            }
        }
    };
}).AddScheme<AuthenticationSchemeOptions, ApiKeyAuthenticationHandler>(
    ApiKeyAuthenticationHandler.SchemeName, _ => { });

builder.Services.AddAuthorization();

var allowedOrigins = builder.Configuration.GetSection("Frontend:AllowedOrigins").Get<string[]>() ?? [];
builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowFrontend", policy =>
    {
        policy.WithOrigins(allowedOrigins)
              .AllowAnyHeader()
              .AllowAnyMethod()
              .WithExposedHeaders("X-Next-After-Id", "Retry-After")
              .AllowCredentials();
    });
});

var app = builder.Build();

app.UseForwardedHeaders();

app.UseExceptionHandler(new ExceptionHandlerOptions
{
    StatusCodeSelector = exception => exception is BadHttpRequestException requestError
        ? requestError.StatusCode : StatusCodes.Status500InternalServerError,
    ExceptionHandler = ApiRequestSecurity.WriteProblemAsync
});
app.UseStatusCodePages(context => ApiRequestSecurity.WriteProblemAsync(context.HttpContext));
app.Use(async (context, next) =>
{
    context.Response.Headers.XContentTypeOptions = "nosniff";
    await next(context);
});

if (app.Environment.IsDevelopment() || app.Configuration.GetValue<bool>("Swagger:Enabled"))
{
    app.UseSwagger();
    app.UseSwaggerUI(c =>
    {
        c.SwaggerEndpoint("/swagger/v1/swagger.json", "OnBoardMe API v1");
        c.RoutePrefix = "swagger";
    });
}

app.Use(async (context, next) =>
{
    foreach (var value in context.Request.Query.SelectMany(pair => pair.Value))
    {
        if (InputText.ContainsNull(value))
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            await ApiRequestSecurity.WriteProblemAsync(context);
            return;
        }
    }

    await next(context);
});

app.UseRouting();
app.UseCors("AllowFrontend");
app.UseWebSockets();
app.Use((context, next) => ApiRequestSecurity.CheckWebSocketOriginAsync(context, next, allowedOrigins));
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

app.MapControllers();
app.MapHub<NotificationHub>("/hub/notifications", options => options.CloseOnAuthenticationExpiration = true);
app.MapHub<ChatHub>("/hub/chat", options => options.CloseOnAuthenticationExpiration = true);

// Finish database initialization before accepting requests.
await using (var scope = app.Services.CreateAsyncScope())
{
    var context = scope.ServiceProvider.GetRequiredService<OnBoardMeDbContext>();
    await context.Database.MigrateAsync();

    if (args is ["--promote-admin", var accountEmail])
    {
        var email = accountEmail.Trim().ToLowerInvariant();
        var updated = await context.Users.Where(user => user.Email == email)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(user => user.Role, UserRole.Admin)
                .SetProperty(user => user.UpdatedAtUtc, DateTime.UtcNow));
        Console.WriteLine(updated == 1 ? "Administrator role granted." : "No account matches that email.");
        Environment.ExitCode = updated == 1 ? 0 : 1;
        return;
    }

    await context.Users.Where(user => user.IsOnline)
        .ExecuteUpdateAsync(setters => setters.SetProperty(user => user.IsOnline, false));
}

app.Run();
