CREATE TABLE "media" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"kind" text NOT NULL,
	"mime" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"bytes" integer NOT NULL,
	"sha256" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"thumb" text DEFAULT 'unknown' NOT NULL,
	"thumb_checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attached_at" timestamp with time zone,
	"is_seed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "media_kind_valid" CHECK ("media"."kind" in ('post', 'avatar')),
	CONSTRAINT "media_mime_valid" CHECK ("media"."mime" in ('image/webp', 'image/gif')),
	CONSTRAINT "media_status_valid" CHECK ("media"."status" in ('pending', 'ready')),
	CONSTRAINT "media_thumb_valid" CHECK ("media"."thumb" in ('unknown', 'ready', 'none')),
	CONSTRAINT "media_size_positive" CHECK ("media"."width" >= 1 and "media"."height" >= 1 and "media"."bytes" >= 1)
);
--> statement-breakpoint
CREATE TABLE "media_uploads" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mentions" (
	"source_type" text NOT NULL,
	"source_id" text NOT NULL,
	"user_id" text NOT NULL,
	CONSTRAINT "mentions_source_type_source_id_user_id_pk" PRIMARY KEY("source_type","source_id","user_id"),
	CONSTRAINT "mentions_source_type_valid" CHECK ("mentions"."source_type" in ('post', 'comment'))
);
--> statement-breakpoint
CREATE TABLE "post_images" (
	"post_id" text NOT NULL,
	"media_id" text NOT NULL,
	"position" integer NOT NULL,
	"alt" text,
	CONSTRAINT "post_images_post_id_position_pk" PRIMARY KEY("post_id","position"),
	CONSTRAINT "post_images_position_valid" CHECK ("post_images"."position" between 0 and 3),
	CONSTRAINT "post_images_alt_length" CHECK (char_length("post_images"."alt") <= 500)
);
--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_type_valid";--> statement-breakpoint
ALTER TABLE "posts" DROP CONSTRAINT "posts_type_valid";--> statement-breakpoint
ALTER TABLE "alert_prefs" ADD COLUMN "mention" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "comment_id" text;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "avatar_media_id" text;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mentions" ADD CONSTRAINT "mentions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_images" ADD CONSTRAINT "post_images_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_images" ADD CONSTRAINT "post_images_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_owner_attached_idx" ON "media" USING btree ("owner_id","attached_at");--> statement-breakpoint
CREATE INDEX "media_uploads_created_at_idx" ON "media_uploads" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "media_uploads_user_created_at_idx" ON "media_uploads" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "mentions_user_id_idx" ON "mentions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "post_images_media_id_idx" ON "post_images" USING btree ("media_id");--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_comment_id_comments_id_fk" FOREIGN KEY ("comment_id") REFERENCES "public"."comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_avatar_media_id_media_id_fk" FOREIGN KEY ("avatar_media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_type_valid" CHECK ("notifications"."type" in ('like', 'comment', 'friend_request', 'friend_accept', 'friend_post', 'mention'));--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_type_valid" CHECK ("posts"."type" in ('text', 'video', 'link', 'prompt', 'image'));