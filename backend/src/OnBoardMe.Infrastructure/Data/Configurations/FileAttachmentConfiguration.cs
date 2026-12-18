using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using OnBoardMe.Core.Entities;

namespace OnBoardMe.Infrastructure.Data.Configurations;

/// <summary>
/// EF Core configuration mapping the FileAttachment domain entity to the 'file_attachments' table.
/// </summary>
public class FileAttachmentConfiguration : IEntityTypeConfiguration<FileAttachment>
{
    public void Configure(EntityTypeBuilder<FileAttachment> builder)
    {
        builder.ToTable("file_attachments");

        builder.HasKey(f => f.Id);

        builder.Property(f => f.OriginalFileName)
            .IsRequired()
            .HasMaxLength(255);

        builder.Property(f => f.StoredFileName)
            .IsRequired()
            .HasMaxLength(255);

        builder.Property(f => f.FilePath)
            .IsRequired()
            .HasMaxLength(500);

        builder.Property(f => f.ContentType)
            .IsRequired()
            .HasMaxLength(100);

        builder.Property(f => f.FileSizeBytes)
            .IsRequired();

        builder.Property(f => f.Type)
            .IsRequired();

        builder.HasIndex(f => new { f.UploaderId, f.Type })
            .HasFilter(""" "Type" = 0 AND "Content" IS NOT NULL """)
            .IsUnique();

        builder.HasOne(f => f.Uploader)
            .WithMany(u => u.UploadedFiles)
            .HasForeignKey(f => f.UploaderId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasOne(f => f.Article)
            .WithMany(a => a.Attachments)
            .HasForeignKey(f => f.ArticleId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.Property(f => f.CreatedAtUtc)
            .IsRequired();
    }
}

