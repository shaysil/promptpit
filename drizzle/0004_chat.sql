CREATE TABLE "conversation_members" (
	"id" text PRIMARY KEY NOT NULL,
	"conversation_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"left_at" timestamp with time zone,
	"last_read_message_id" text,
	"muted" boolean DEFAULT false NOT NULL,
	"is_seed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "conversation_members_role_valid" CHECK ("conversation_members"."role" in ('owner', 'member')),
	CONSTRAINT "conversation_members_period_valid" CHECK ("conversation_members"."left_at" is null or "conversation_members"."left_at" >= "conversation_members"."joined_at")
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"name" text,
	"direct_key" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_message_at" timestamp with time zone,
	"is_seed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "conversations_direct_key_unique" UNIQUE("direct_key"),
	CONSTRAINT "conversations_kind_valid" CHECK ("conversations"."kind" in ('direct', 'group')),
	CONSTRAINT "conversations_shape" CHECK (("conversations"."kind" = 'direct' and "conversations"."direct_key" is not null and "conversations"."name" is null) or ("conversations"."kind" = 'group' and "conversations"."direct_key" is null and "conversations"."name" is not null and char_length("conversations"."name") between 1 and 60))
);
--> statement-breakpoint
CREATE TABLE "message_images" (
	"message_id" text NOT NULL,
	"media_id" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "message_images_message_id_position_pk" PRIMARY KEY("message_id","position"),
	CONSTRAINT "message_images_position_valid" CHECK ("message_images"."position" between 0 and 3)
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" text PRIMARY KEY NOT NULL,
	"conversation_id" text NOT NULL,
	"author_id" text,
	"client_id" text NOT NULL,
	"body" text,
	"code_text" text,
	"code_label" text,
	"shared_post_id" text,
	"system" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"edited_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"is_seed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "messages_code_length" CHECK (char_length("messages"."code_text") <= 20000),
	CONSTRAINT "messages_code_label_length" CHECK (char_length("messages"."code_label") <= 30),
	CONSTRAINT "messages_code_label_needs_code" CHECK ("messages"."code_label" is null or "messages"."code_text" is not null),
	CONSTRAINT "messages_system_has_no_content" CHECK ("messages"."system" is null or ("messages"."body" is null and "messages"."code_text" is null and "messages"."shared_post_id" is null))
);
--> statement-breakpoint
ALTER TABLE "media" DROP CONSTRAINT "media_kind_valid";--> statement-breakpoint
ALTER TABLE "mentions" DROP CONSTRAINT "mentions_source_type_valid";--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "conversation_id" text;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "message_id" text;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "show_online" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_members" ADD CONSTRAINT "conversation_members_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_members" ADD CONSTRAINT "conversation_members_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_images" ADD CONSTRAINT "message_images_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_images" ADD CONSTRAINT "message_images_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversation_members_user_left_idx" ON "conversation_members" USING btree ("user_id","left_at");--> statement-breakpoint
CREATE INDEX "conversation_members_conversation_user_idx" ON "conversation_members" USING btree ("conversation_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_members_active_idx" ON "conversation_members" USING btree ("conversation_id","user_id") WHERE "conversation_members"."left_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "message_images_media_id_idx" ON "message_images" USING btree ("media_id");--> statement-breakpoint
CREATE INDEX "messages_conversation_id_idx" ON "messages" USING btree ("conversation_id","id" DESC NULLS FIRST);--> statement-breakpoint
CREATE UNIQUE INDEX "messages_author_client_idx" ON "messages" USING btree ("author_id","client_id");--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_kind_valid" CHECK ("media"."kind" in ('post', 'avatar', 'message'));--> statement-breakpoint
ALTER TABLE "mentions" ADD CONSTRAINT "mentions_source_type_valid" CHECK ("mentions"."source_type" in ('post', 'comment', 'message'));