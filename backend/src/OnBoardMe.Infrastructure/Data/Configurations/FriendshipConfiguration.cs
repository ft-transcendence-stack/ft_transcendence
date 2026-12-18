using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using OnBoardMe.Core.Entities;

namespace OnBoardMe.Infrastructure.Data.Configurations;

/// <summary>
/// EF Core configuration mapping the Friendship domain entity to the 'friendships' table.
/// </summary>
public class FriendshipConfiguration : IEntityTypeConfiguration<Friendship>
{
    public const string UserPairIndex = "IX_friendships_UserPair";

    public void Configure(EntityTypeBuilder<Friendship> builder)
    {
        builder.ToTable("friendships");

        builder.HasKey(f => f.Id);

        builder.HasOne(f => f.Requester)
            .WithMany(u => u.SentFriendRequests)
            .HasForeignKey(f => f.RequesterId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasOne(f => f.Addressee)
            .WithMany(u => u.ReceivedFriendRequests)
            .HasForeignKey(f => f.AddresseeId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.Property<int>("FirstUserId")
            .HasComputedColumnSql("""LEAST("RequesterId", "AddresseeId")""", stored: true);
        builder.Property<int>("SecondUserId")
            .HasComputedColumnSql("""GREATEST("RequesterId", "AddresseeId")""", stored: true);
        builder.HasIndex("FirstUserId", "SecondUserId").HasDatabaseName(UserPairIndex).IsUnique();

        builder.Property(f => f.Status)
            .IsRequired()
            .IsConcurrencyToken();

        builder.Property(f => f.CreatedAtUtc)
            .IsRequired();
    }
}

