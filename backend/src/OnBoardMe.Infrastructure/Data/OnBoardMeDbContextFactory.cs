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
        // A database is not required to model or script migrations. Online EF commands
        // take their target from the environment or an explicit --connection argument.
        const string defaultConnection = "Host=localhost;Port=5432;Database=onboardme_db;Username=postgres";

        var envConnection = Environment.GetEnvironmentVariable("ConnectionStrings__DefaultConnection");
        var connectionString = !string.IsNullOrWhiteSpace(envConnection) ? envConnection : defaultConnection;

        var optionsBuilder = new DbContextOptionsBuilder<OnBoardMeDbContext>();
        optionsBuilder.UseNpgsql(connectionString, b => b.MigrationsAssembly(typeof(OnBoardMeDbContext).Assembly.FullName));

        return new OnBoardMeDbContext(optionsBuilder.Options);
    }
}
