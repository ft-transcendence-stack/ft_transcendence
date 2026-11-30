using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace OnBoardMe.Infrastructure.Data;

/// <summary>
/// Design-time factory for creating DbContext instances during EF Core migrations.
/// </summary>
public class OnBoardMeDbContextFactory : IDesignTimeDbContextFactory<OnBoardMeDbContext>
{
    public OnBoardMeDbContext CreateDbContext(string[] args)
    {
        var defaultConnection = "Host=localhost;Port=5432;Database=onboardme_db;Username=postgres;Password=SuperSecretPassword123!";

        var envConnection = Environment.GetEnvironmentVariable("ConnectionStrings__DefaultConnection");
        var connectionString = !string.IsNullOrWhiteSpace(envConnection) ? envConnection : defaultConnection;

        var optionsBuilder = new DbContextOptionsBuilder<OnBoardMeDbContext>();
        optionsBuilder.UseNpgsql(connectionString, b => b.MigrationsAssembly(typeof(OnBoardMeDbContext).Assembly.FullName));

        return new OnBoardMeDbContext(optionsBuilder.Options);
    }
}
