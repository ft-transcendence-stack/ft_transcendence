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
    public DbSet<Category> Categories => Set<Category>();
    public DbSet<Tag> Tags => Set<Tag>();
    public DbSet<ArticleTag> ArticleTags => Set<ArticleTag>();
    public DbSet<Friendship> Friendships => Set<Friendship>();
    public DbSet<ChatMessage> ChatMessages => Set<ChatMessage>();
    public DbSet<Notification> Notifications => Set<Notification>();
    public DbSet<FileAttachment> FileAttachments => Set<FileAttachment>();
    public DbSet<ApiKey> ApiKeys => Set<ApiKey>();
    public DbSet<ArticleImport> ArticleImports => Set<ArticleImport>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(OnBoardMeDbContext).Assembly);
        modelBuilder.Entity<ArticleImport>(entity =>
        {
            entity.ToTable("article_imports");
            entity.HasKey(batch => new { batch.UserId, batch.Digest });
            entity.Property(batch => batch.Digest).HasMaxLength(64);
            entity.HasOne<User>().WithMany().HasForeignKey(batch => batch.UserId).OnDelete(DeleteBehavior.Cascade);
        });
    }
}
