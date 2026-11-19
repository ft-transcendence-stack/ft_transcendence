using Microsoft.EntityFrameworkCore;
using OnBoardMe.Core.Entities;

namespace OnBoardMe.Infrastructure.Data;

/// <summary>
/// Entity Framework Core database context for the OnBoardMe platform.
/// </summary>
public class OnBoardMeDbContext : DbContext
{
    public OnBoardMeDbContext(DbContextOptions<OnBoardMeDbContext> options)
        : base(options)
    {
    }

    public DbSet<User> Users => Set<User>();
    public DbSet<Article> Articles => Set<Article>();
    public DbSet<Comment> Comments => Set<Comment>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(OnBoardMeDbContext).Assembly);
    }
}

