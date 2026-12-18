using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using OnBoardMe.Api.Extensions;
using OnBoardMe.Api.Services;
using OnBoardMe.Core.DTOs;
using OnBoardMe.Core.Interfaces;

namespace OnBoardMe.Api.Controllers;

/// <summary>
/// Web API controller managing direct 1-on-1 conversation history, unread counts, and message dispatch.
/// </summary>
[ApiController]
[Route("api/[controller]")]
[Authorize]
public class ChatController : ControllerBase
{
    private readonly IUnitOfWork _unitOfWork;
    private readonly ChatDispatchService _chatDispatchService;

    public ChatController(IUnitOfWork unitOfWork, ChatDispatchService chatDispatchService)
    {
        _unitOfWork = unitOfWork;
        _chatDispatchService = chatDispatchService;
    }

    /// <summary>
    /// Lists active direct conversations for the authenticated user with last message and unread counts.
    /// </summary>
    [HttpGet("conversations")]
    [ProducesResponseType(typeof(IEnumerable<ConversationSummaryDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> GetConversations(CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var conversations = await _unitOfWork.ChatMessages.GetUserConversationsAsync(currentUserId.Value, cancellationToken);
        return Ok(conversations);
    }

    /// <summary>
    /// Retrieves paginated direct message history between the authenticated user and a partner user.
    /// </summary>
    [HttpGet("messages/{partnerId:int}")]
    [ProducesResponseType(typeof(PagedResponseDto<ChatMessageDto>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetMessages(
        int partnerId,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 30,
        CancellationToken cancellationToken = default)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var partner = await _unitOfWork.Users.GetByIdAsync(partnerId, cancellationToken);
        if (partner is null)
        {
            return Problem($"User with ID {partnerId} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        var (items, totalCount) = await _unitOfWork.ChatMessages.GetConversationAsync(
            currentUserId.Value,
            partnerId,
            page,
            pageSize,
            cancellationToken
        );

        var mapped = items.Select(ChatDispatchService.MapToDto).ToList();
        var safePage = page > 0 ? page : 1;
        var safePageSize = pageSize > 0 ? (pageSize > 100 ? 100 : pageSize) : 30;

        return Ok(PagedResponseDto<ChatMessageDto>.Create(mapped, totalCount, safePage, safePageSize));
    }

    /// <summary>
    /// Sends and persists a direct chat message to another user, broadcasting it over SignalR.
    /// </summary>
    [HttpPost("messages/{partnerId:int}")]
    [ProducesResponseType(typeof(ChatMessageDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<IActionResult> SendMessage(
        int partnerId,
        [FromBody] SendMessageDto dto,
        CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var result = await _chatDispatchService.SendMessageAsync(currentUserId.Value, partnerId, dto.Content, cancellationToken);
        if (!result.Succeeded || result.Message is null)
        {
            return Problem(result.ErrorMessage, statusCode: result.StatusCode);
        }

        return StatusCode(StatusCodes.Status201Created, result.Message);
    }

    /// <summary>
    /// Marks all unread messages from a partner user as read and emits a real-time read receipt.
    /// </summary>
    [HttpPost("messages/{partnerId:int}/read")]
    [ProducesResponseType(typeof(MarkedAsReadCountDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> MarkAsRead(int partnerId, CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var partner = await _unitOfWork.Users.GetByIdAsync(partnerId, cancellationToken);
        if (partner is null)
        {
            return Problem($"User with ID {partnerId} not found.", statusCode: StatusCodes.Status404NotFound);
        }

        var markedCount = await _chatDispatchService.MarkConversationAsReadAsync(currentUserId.Value, partnerId, cancellationToken);
        return Ok(new MarkedAsReadCountDto(markedCount));
    }

    /// <summary>
    /// Returns the total count of unread direct chat messages for the authenticated user.
    /// </summary>
    [HttpGet("unread-count")]
    [ProducesResponseType(typeof(UnreadChatCountDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<IActionResult> GetUnreadCount(CancellationToken cancellationToken)
    {
        var currentUserId = User.GetUserId();
        if (currentUserId is null)
        {
            return Problem("Authentication token is missing or invalid.", statusCode: StatusCodes.Status401Unauthorized);
        }

        var unreadCount = await _unitOfWork.ChatMessages.GetUnreadCountAsync(currentUserId.Value, cancellationToken);
        return Ok(new UnreadChatCountDto(unreadCount));
    }
}

