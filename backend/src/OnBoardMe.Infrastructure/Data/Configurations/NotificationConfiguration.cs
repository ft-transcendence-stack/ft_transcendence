using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using OnBoardMe.Core.Entities;

namespace OnBoardMe.Infrastructure.Data.Configurations;

/// <summary>
/// EF Core configuration mapping the Notification domain entity to the 'notifications' table.
/// </summary>
public class NotificationConfiguration : IEntityTypeConfiguration<Notification>
{
    public void Configure(EntityTypeBuilder<Notification> builder)
    {
        builder.ToTable("notifications");

        builder.HasIndex(notification => notification.Id, "IX_notifications_PendingDelivery")
            .HasFilter(""" "PendingDelivery" """);

        builder.HasKey(n => n.Id);

        builder.Property(n => n.Title)
            .IsRequired()
            .HasMaxLength(200);

        builder.Property(n => n.Message)
            .IsRequired()
            .HasMaxLength(1000);

        builder.Property(n => n.Type)
            .IsRequired();

        builder.Property(n => n.IsRead)
            .HasDefaultValue(false);

        builder.Property(n => n.RelatedEntityType)
            .HasMaxLength(100);

        builder.HasOne(n => n.User)
            .WithMany(u => u.Notifications)
            .HasForeignKey(n => n.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasIndex(n => new { n.UserId, n.IsRead, n.CreatedAtUtc });

        builder.Property(n => n.CreatedAtUtc)
            .IsRequired();
    }
}

