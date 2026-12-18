using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OnBoardMe.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class TrackArticleImports : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "article_imports",
                columns: table => new
                {
                    UserId = table.Column<int>(type: "integer", nullable: false),
                    Digest = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    ArticleCount = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_article_imports", x => new { x.UserId, x.Digest });
                    table.ForeignKey(
                        name: "FK_article_imports_users_UserId",
                        column: x => x.UserId,
                        principalTable: "users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "article_imports");
        }
    }
}
