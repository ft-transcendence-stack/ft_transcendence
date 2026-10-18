# Use the official .NET SDK image for building
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src

# Copy the project file and restore dependencies
COPY ["OnBoardMe.API.csproj", "./"]
RUN dotnet restore "OnBoardMe.API.csproj"

# Copy the rest of the source code and build
COPY . .
RUN dotnet publish "OnBoardMe.API.csproj" -c Release -o /app/publish /p:UseAppHost=false

# Use the lightweight ASP.NET runtime image for the final container
FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS final
WORKDIR /app
COPY --from=build /app/publish .

# Expose port 8080 (which matches our docker-compose.yml proxy setup)
EXPOSE 8080
ENTRYPOINT ["dotnet", "OnBoardMe.API.dll"]