ARG DOTNET_VERSION=10.0

# Build stage: use official .NET SDK image
FROM mcr.microsoft.com/dotnet/sdk:${DOTNET_VERSION} AS build
WORKDIR /src

# Copy solution and project files for layer caching
COPY ["OnBoardMe.sln", "./"]
COPY ["src/OnBoardMe.Core/OnBoardMe.Core.csproj", "src/OnBoardMe.Core/"]
COPY ["src/OnBoardMe.Infrastructure/OnBoardMe.Infrastructure.csproj", "src/OnBoardMe.Infrastructure/"]
COPY ["src/OnBoardMe.Api/OnBoardMe.Api.csproj", "src/OnBoardMe.Api/"]

# Restore dependencies targeting the Web API project
RUN dotnet restore "src/OnBoardMe.Api/OnBoardMe.Api.csproj"

# Copy the remaining source files and compile
COPY . .
RUN dotnet publish "src/OnBoardMe.Api/OnBoardMe.Api.csproj" -c Release -o /app/publish /p:UseAppHost=false

# Final stage: lightweight ASP.NET Core runtime image
FROM mcr.microsoft.com/dotnet/aspnet:${DOTNET_VERSION} AS final
WORKDIR /app
COPY --from=build /app/publish .

# Expose port 8080 (matching docker-compose.yml proxy setup)
EXPOSE 8080
ENTRYPOINT ["dotnet", "OnBoardMe.Api.dll"]
