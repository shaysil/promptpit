CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TABLE "listing_ratings" (
	"post_id" text NOT NULL,
	"user_id" text NOT NULL,
	"stars" integer NOT NULL,
	"review" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"edited_at" timestamp with time zone,
	"is_seed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "listing_ratings_post_id_user_id_pk" PRIMARY KEY("post_id","user_id"),
	CONSTRAINT "listing_ratings_stars_valid" CHECK ("listing_ratings"."stars" between 1 and 5)
);
--> statement-breakpoint
CREATE TABLE "listing_saves" (
	"post_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_seed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "listing_saves_post_id_user_id_pk" PRIMARY KEY("post_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "listing_uses" (
	"post_id" text NOT NULL,
	"user_id" text NOT NULL,
	"first_at" timestamp with time zone DEFAULT now() NOT NULL,
	"via" text NOT NULL,
	"is_seed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "listing_uses_post_id_user_id_pk" PRIMARY KEY("post_id","user_id"),
	CONSTRAINT "listing_uses_via_valid" CHECK ("listing_uses"."via" in ('copy', 'github', 'template'))
);
--> statement-breakpoint
CREATE TABLE "listings" (
	"post_id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"title_key" text NOT NULL,
	"category" text NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"notes" text,
	"is_template" boolean DEFAULT false NOT NULL,
	"search_text" text NOT NULL,
	"listed_at" timestamp with time zone NOT NULL,
	"unlisted_at" timestamp with time zone,
	"updated_at" timestamp with time zone NOT NULL,
	"save_count" integer DEFAULT 0 NOT NULL,
	"used_count" integer DEFAULT 0 NOT NULL,
	"rating_count" integer DEFAULT 0 NOT NULL,
	"rating_sum" integer DEFAULT 0 NOT NULL,
	"bayes_score" numeric GENERATED ALWAYS AS ((rating_sum + 10.5) / (rating_count + 3)) STORED,
	"is_seed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "listings_category_valid" CHECK ("listings"."category" in ('prompts', 'prompt_packs', 'agent_skills', 'claude_md', 'code_snippets', 'ui_components', 'templates', 'scripts_tools')),
	CONSTRAINT "listings_counts_nonneg" CHECK ("listings"."save_count" >= 0 and "listings"."used_count" >= 0 and "listings"."rating_count" >= 0 and "listings"."rating_sum" >= 0)
);
--> statement-breakpoint
CREATE TABLE "market_actions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "market_actions_kind_valid" CHECK ("market_actions"."kind" in ('listing', 'rating'))
);
--> statement-breakpoint
ALTER TABLE "notifications" DROP CONSTRAINT "notifications_type_valid";--> statement-breakpoint
ALTER TABLE "posts" DROP CONSTRAINT "posts_type_valid";--> statement-breakpoint
ALTER TABLE "alert_prefs" ADD COLUMN "listing_saved" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "alert_prefs" ADD COLUMN "listing_reviewed" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "listing_ratings" ADD CONSTRAINT "listing_ratings_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_ratings" ADD CONSTRAINT "listing_ratings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_saves" ADD CONSTRAINT "listing_saves_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_saves" ADD CONSTRAINT "listing_saves_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_uses" ADD CONSTRAINT "listing_uses_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_uses" ADD CONSTRAINT "listing_uses_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_actions" ADD CONSTRAINT "market_actions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "listing_ratings_post_created_at_idx" ON "listing_ratings" USING btree ("post_id","created_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "listing_ratings_user_id_idx" ON "listing_ratings" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "listing_saves_created_at_idx" ON "listing_saves" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "listing_saves_user_id_idx" ON "listing_saves" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "listing_uses_user_id_idx" ON "listing_uses" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "listings_title_key_trgm_idx" ON "listings" USING gin ("title_key" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "listings_search_text_trgm_idx" ON "listings" USING gin ("search_text" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "listings_tags_idx" ON "listings" USING gin ("tags");--> statement-breakpoint
CREATE INDEX "listings_listed_at_idx" ON "listings" USING btree ("listed_at" DESC NULLS FIRST,"post_id" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "listings_save_count_idx" ON "listings" USING btree ("save_count" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "listings_used_count_idx" ON "listings" USING btree ("used_count" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "listings_bayes_score_idx" ON "listings" USING btree ("bayes_score" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "market_actions_user_kind_created_at_idx" ON "market_actions" USING btree ("user_id","kind","created_at");--> statement-breakpoint
CREATE INDEX "market_actions_created_at_idx" ON "market_actions" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_type_valid" CHECK ("notifications"."type" in ('like', 'comment', 'friend_request', 'friend_accept', 'friend_post', 'mention', 'listing_saved', 'listing_reviewed'));--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_type_valid" CHECK ("posts"."type" in ('text', 'video', 'link', 'prompt', 'image', 'code'));