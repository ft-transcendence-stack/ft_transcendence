using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OnBoardMe.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class UniqueFriendshipPair : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_friendships_RequesterId_AddresseeId",
                table: "friendships");

            migrationBuilder.AddColumn<int>(
                name: "FirstUserId",
                table: "friendships",
                type: "integer",
                nullable: false,
                computedColumnSql: "LEAST(\"RequesterId\", \"AddresseeId\")",
                stored: true);

            migrationBuilder.AddColumn<int>(
                name: "SecondUserId",
                table: "friendships",
                type: "integer",
                nullable: false,
                computedColumnSql: "GREATEST(\"RequesterId\", \"AddresseeId\")",
                stored: true);

            migrationBuilder.CreateIndex(
                name: "IX_friendships_RequesterId",
                table: "friendships",
                column: "RequesterId");

            // Old versions could store opposite-direction rows for one pair.
            // Preserve the strongest state, then the most recent row within that state.
            migrationBuilder.Sql(
                """
                WITH ranked AS (
                    SELECT "Id", ROW_NUMBER() OVER (
                        PARTITION BY "FirstUserId", "SecondUserId"
                        ORDER BY CASE "Status" WHEN 3 THEN 0 WHEN 1 THEN 1 WHEN 0 THEN 2 ELSE 3 END,
                                 COALESCE("UpdatedAtUtc", "CreatedAtUtc") DESC, "Id" DESC
                    ) AS rank
                    FROM friendships
                )
                DELETE FROM friendships AS duplicate
                USING ranked
                WHERE duplicate."Id" = ranked."Id" AND ranked.rank > 1;
                """);

            migrationBuilder.CreateIndex(
                name: "IX_friendships_UserPair",
                table: "friendships",
                columns: new[] { "FirstUserId", "SecondUserId" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_friendships_RequesterId",
                table: "friendships");

            migrationBuilder.DropIndex(
                name: "IX_friendships_UserPair",
                table: "friendships");

            migrationBuilder.DropColumn(
                name: "FirstUserId",
                table: "friendships");

            migrationBuilder.DropColumn(
                name: "SecondUserId",
                table: "friendships");

            migrationBuilder.CreateIndex(
                name: "IX_friendships_RequesterId_AddresseeId",
                table: "friendships",
                columns: new[] { "RequesterId", "AddresseeId" },
                unique: true);
        }
    }
}
