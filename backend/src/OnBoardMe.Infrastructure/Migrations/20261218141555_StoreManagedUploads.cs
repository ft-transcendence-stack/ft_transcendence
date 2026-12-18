using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OnBoardMe.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class StoreManagedUploads : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_file_attachments_articles_ArticleId",
                table: "file_attachments");

            migrationBuilder.DropIndex(
                name: "IX_file_attachments_UploaderId",
                table: "file_attachments");

            migrationBuilder.AddColumn<byte[]>(
                name: "Content",
                table: "file_attachments",
                type: "bytea",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_file_attachments_UploaderId_Type",
                table: "file_attachments",
                columns: new[] { "UploaderId", "Type" },
                unique: true,
                filter: " \"Type\" = 0 AND \"Content\" IS NOT NULL ");

            migrationBuilder.AddForeignKey(
                name: "FK_file_attachments_articles_ArticleId",
                table: "file_attachments",
                column: "ArticleId",
                principalTable: "articles",
                principalColumn: "Id",
                onDelete: ReferentialAction.Cascade);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_file_attachments_articles_ArticleId",
                table: "file_attachments");

            migrationBuilder.DropIndex(
                name: "IX_file_attachments_UploaderId_Type",
                table: "file_attachments");

            migrationBuilder.DropColumn(
                name: "Content",
                table: "file_attachments");

            migrationBuilder.CreateIndex(
                name: "IX_file_attachments_UploaderId",
                table: "file_attachments",
                column: "UploaderId");

            migrationBuilder.AddForeignKey(
                name: "FK_file_attachments_articles_ArticleId",
                table: "file_attachments",
                column: "ArticleId",
                principalTable: "articles",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }
    }
}
