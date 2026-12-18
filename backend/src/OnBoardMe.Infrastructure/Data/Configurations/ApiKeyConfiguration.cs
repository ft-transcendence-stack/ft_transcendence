using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using OnBoardMe.Core.Entities;

namespace OnBoardMe.Infrastructure.Data.Configurations;

/// <summary>
/// EF Core configuration mapping the ApiKey domain entity to the 'api_keys' table.
/// </summary>
public class ApiKeyConfiguration : IEntityTypeConfiguration<ApiKey>
{
    public void Configure(EntityTypeBuilder<ApiKey> builder)
    {
        builder.ToTable("api_keys");

        builder.HasKey(k => k.Id);

        builder.Property(k => k.KeyHash)
            .IsRequired()
            .HasMaxLength(128);

        builder.HasIndex(k => k.KeyHash)
            .IsUnique();

        builder.Property(k => k.Name)
            .IsRequired()
            .HasMaxLength(100);

        builder.Property(k => k.IsActive)
            .HasDefaultValue(true);

        builder.Property(k => k.RateLimitPerMinute)
            .HasDefaultValue(60);

        builder.HasOne(k => k.Owner)
            .WithMany(u => u.ApiKeys)
            .HasForeignKey(k => k.OwnerId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.Property(k => k.CreatedAtUtc)
            .IsRequired();
    }
}

