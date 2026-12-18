using System.Text;
using Microsoft.AspNetCore.Http;
using OnBoardMe.Api.Services;
using OnBoardMe.Core.Enums;

namespace OnBoardMe.UnitTests;

public class FileUploadTests
{
    [Fact]
    public async Task AcceptsUtf8TextAndKeepsOnlyTheLeafFileName()
    {
        var content = Encoding.UTF8.GetBytes("Notes\nfrom the test");
        using var stream = new MemoryStream(content);
        var file = new FormFile(stream, 0, stream.Length, "file", @"folder\notes.txt");

        var result = await FileUploads.ReadAsync(file, 12, AttachmentType.ArticleAttachment, CancellationToken.None);

        Assert.NotNull(result);
        Assert.Equal("notes.txt", result.OriginalFileName);
        Assert.Equal("text/plain", result.ContentType);
        Assert.Equal(content, result.Content);
        Assert.Equal(12, result.UploaderId);
    }

    [Theory]
    [InlineData("image.png", AttachmentType.Avatar)]
    [InlineData("notes.txt", AttachmentType.Avatar)]
    [InlineData("unsupported.svg", AttachmentType.ArticleAttachment)]
    public async Task RejectsUnsupportedContent(string fileName, AttachmentType type)
    {
        using var stream = new MemoryStream("Plain text fixture"u8.ToArray());
        var file = new FormFile(stream, 0, stream.Length, "file", fileName);

        Assert.Null(await FileUploads.ReadAsync(file, 12, type, CancellationToken.None));
    }
}
