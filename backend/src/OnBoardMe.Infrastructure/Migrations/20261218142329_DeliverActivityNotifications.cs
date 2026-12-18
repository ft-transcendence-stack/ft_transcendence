using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OnBoardMe.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class DeliverActivityNotifications : Migration
    {
        private static readonly (string Table, string Operations)[] Sources =
        [
            ("articles", "INSERT OR UPDATE OR DELETE"),
            ("categories", "INSERT OR UPDATE OR DELETE"),
            ("comments", "INSERT OR UPDATE OR DELETE"),
            ("friendships", "INSERT OR UPDATE OR DELETE"),
            ("chat_messages", "INSERT"),
            ("users", "INSERT OR UPDATE"),
            ("file_attachments", "INSERT OR DELETE"),
            ("api_keys", "INSERT OR UPDATE OR DELETE")
        ];

        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "PendingDelivery",
                table: "notifications",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateIndex(
                name: "IX_notifications_PendingDelivery",
                table: "notifications",
                column: "Id",
                filter: " \"PendingDelivery\" ");

            // The activity and inbox rows commit together, including bulk and public API writes.
            // Type values are the persisted OnBoardMe.Core.Enums.NotificationType values.
            migrationBuilder.Sql(
                """
                CREATE FUNCTION onboardme_record_notification() RETURNS trigger
                LANGUAGE plpgsql AS $$
                DECLARE
                    entity_id integer;
                    entity_type text;
                    event_type integer;
                    event_title text;
                    owner_id integer;
                    parent_id integer;
                    parent_owner_id integer;
                    parent_status integer;
                    recipients integer[] := ARRAY[]::integer[];
                    everyone boolean := false;
                    admins boolean := false;
                BEGIN
                    entity_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."Id" ELSE NEW."Id" END;

                    CASE TG_TABLE_NAME
                    WHEN 'articles' THEN
                        IF TG_OP = 'UPDATE' AND
                           ROW(OLD."Title", OLD."Content", OLD."Category", OLD."CategoryId", OLD."Status", OLD."UpdatedAtUtc") IS NOT DISTINCT FROM
                           ROW(NEW."Title", NEW."Content", NEW."Category", NEW."CategoryId", NEW."Status", NEW."UpdatedAtUtc") THEN
                            RETURN NULL;
                        END IF;
                        entity_type := 'article';
                        recipients := ARRAY[CASE WHEN TG_OP = 'DELETE' THEN OLD."AuthorId" ELSE NEW."AuthorId" END];
                        everyone := CASE TG_OP
                            WHEN 'INSERT' THEN NEW."Status" = 1
                            WHEN 'DELETE' THEN OLD."Status" = 1
                            ELSE OLD."Status" = 1 OR NEW."Status" = 1 END;
                        admins := true;
                        event_type := CASE TG_OP WHEN 'INSERT' THEN 1 WHEN 'DELETE' THEN 7 ELSE 2 END;
                        event_title := CASE TG_OP WHEN 'INSERT' THEN 'Article created'
                            WHEN 'DELETE' THEN 'Article deleted' ELSE 'Article updated' END;
                    WHEN 'categories' THEN
                        entity_type := 'category';
                        everyone := true;
                        event_type := CASE TG_OP WHEN 'INSERT' THEN 10 WHEN 'DELETE' THEN 12 ELSE 11 END;
                        event_title := CASE TG_OP WHEN 'INSERT' THEN 'Category created'
                            WHEN 'DELETE' THEN 'Category deleted' ELSE 'Category updated' END;
                    WHEN 'comments' THEN
                        owner_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."AuthorId" ELSE NEW."AuthorId" END;
                        parent_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."ArticleId" ELSE NEW."ArticleId" END;
                        SELECT "AuthorId", "Status" INTO parent_owner_id, parent_status FROM articles WHERE "Id" = parent_id;
                        IF NOT FOUND THEN
                            RETURN NULL;
                        END IF;
                        recipients := ARRAY[parent_owner_id];
                        IF parent_status = 1 OR EXISTS (SELECT 1 FROM users WHERE "Id" = owner_id AND "Role" = 3) THEN
                            recipients := array_append(recipients, owner_id);
                        END IF;
                        entity_type := 'article';
                        entity_id := parent_id;
                        event_type := CASE TG_OP WHEN 'INSERT' THEN 3 WHEN 'DELETE' THEN 9 ELSE 8 END;
                        event_title := CASE TG_OP WHEN 'INSERT' THEN 'Comment added'
                            WHEN 'DELETE' THEN 'Comment deleted' ELSE 'Comment updated' END;
                    WHEN 'friendships' THEN
                        entity_type := 'friendship';
                        IF TG_OP = 'DELETE' THEN
                            recipients := CASE WHEN OLD."Status" = 0 THEN ARRAY[OLD."AddresseeId"]
                                ELSE ARRAY[OLD."RequesterId", OLD."AddresseeId"] END;
                            event_type := CASE WHEN OLD."Status" = 0 THEN 15 ELSE 16 END;
                            event_title := CASE WHEN OLD."Status" = 0 THEN 'Friend request cancelled' ELSE 'Friendship removed' END;
                        ELSIF NEW."Status" = 0 THEN
                            recipients := ARRAY[NEW."AddresseeId"];
                            event_type := 4;
                            event_title := 'Friend request received';
                        ELSE
                            recipients := ARRAY[NEW."RequesterId"];
                            event_type := CASE WHEN NEW."Status" = 1 THEN 5 ELSE 15 END;
                            event_title := CASE WHEN NEW."Status" = 1 THEN 'Friend request accepted' ELSE 'Friend request updated' END;
                        END IF;
                    WHEN 'chat_messages' THEN
                        recipients := ARRAY[NEW."ReceiverId"];
                        entity_type := 'chat';
                        entity_id := NEW."SenderId";
                        event_type := 17;
                        event_title := 'New chat message';
                    WHEN 'users' THEN
                        recipients := ARRAY[NEW."Id"];
                        entity_type := 'user';
                        IF TG_OP = 'INSERT' THEN
                            event_type := 0;
                            event_title := 'Welcome to OnBoardMe';
                        ELSIF NEW."Role" IS DISTINCT FROM OLD."Role" THEN
                            event_type := 14;
                            event_title := 'Account role changed';
                        ELSIF ROW(NEW."Username", NEW."AvatarUrl") IS DISTINCT FROM ROW(OLD."Username", OLD."AvatarUrl") THEN
                            event_type := 13;
                            event_title := 'Profile updated';
                        ELSE
                            RETURN NULL;
                        END IF;
                    WHEN 'file_attachments' THEN
                        parent_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."ArticleId" ELSE NEW."ArticleId" END;
                        IF parent_id IS NULL THEN
                            IF TG_OP <> 'INSERT' OR NEW."Type" <> 0 THEN
                                RETURN NULL;
                            END IF;
                            recipients := ARRAY[NEW."UploaderId"];
                            entity_type := 'user';
                            entity_id := NEW."UploaderId";
                            event_type := 13;
                            event_title := 'Avatar uploaded';
                        ELSE
                            SELECT "AuthorId" INTO owner_id FROM articles WHERE "Id" = parent_id;
                            IF NOT FOUND THEN
                                RETURN NULL;
                            END IF;
                            recipients := ARRAY[owner_id];
                            entity_type := 'article';
                            entity_id := parent_id;
                            event_type := 18;
                            event_title := CASE TG_OP WHEN 'DELETE' THEN 'Attachment removed' ELSE 'Attachment uploaded' END;
                        END IF;
                    WHEN 'api_keys' THEN
                        IF TG_OP = 'UPDATE' AND NEW."IsActive" = OLD."IsActive" THEN
                            RETURN NULL;
                        END IF;
                        recipients := ARRAY[CASE WHEN TG_OP = 'DELETE' THEN OLD."OwnerId" ELSE NEW."OwnerId" END];
                        entity_type := 'apiKey';
                        event_type := 19;
                        event_title := CASE WHEN TG_OP = 'INSERT' THEN 'Public API key created' ELSE 'Public API key revoked' END;
                    END CASE;

                    INSERT INTO notifications
                        ("UserId", "Title", "Message", "Type", "IsRead", "PendingDelivery",
                         "RelatedEntityType", "RelatedEntityId", "CreatedAtUtc")
                    SELECT "Id", event_title, event_title, event_type, false, true, entity_type, entity_id, statement_timestamp()
                    FROM users
                    WHERE everyone OR (admins AND "Role" = 3) OR "Id" = ANY(recipients);
                    RETURN NULL;
                END;
                $$;
                """);

            foreach (var (table, operations) in Sources)
            {
                migrationBuilder.Sql($"""
                    CREATE TRIGGER record_activity_notification AFTER {operations} ON {table}
                    FOR EACH ROW EXECUTE FUNCTION onboardme_record_notification();
                    """);
            }
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            foreach (var (table, _) in Sources)
            {
                migrationBuilder.Sql($"DROP TRIGGER record_activity_notification ON {table};");
            }
            migrationBuilder.Sql("DROP FUNCTION onboardme_record_notification();");

            migrationBuilder.DropIndex(
                name: "IX_notifications_PendingDelivery",
                table: "notifications");

            migrationBuilder.DropColumn(
                name: "PendingDelivery",
                table: "notifications");
        }
    }
}
