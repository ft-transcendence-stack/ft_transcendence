using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using OnBoardMe.Core.Entities;

namespace OnBoardMe.Infrastructure.Data.Configurations;

/// <summary>
/// EF Core configuration mapping the Tag domain entity to the 'tags' table.
/// </summary>
public class TagConfiguration : IEntityTypeConfiguration<Tag>
{
    public void Configure(EntityTypeBuilder<Tag> builder)
    {
        builder.ToTable("tags");

        builder.HasKey(t => t.Id);

        builder.Property(t => t.Name)
            .IsRequired()
            .HasMaxLength(50);

        builder.HasIndex(t => t.Name)
            .IsUnique();

        builder.Property(t => t.Slug)
            .IsRequired()
            .HasMaxLength(60);

        builder.HasIndex(t => t.Slug)
            .IsUnique();

        builder.Property(t => t.CreatedAtUtc)
            .IsRequired();
    }
}

