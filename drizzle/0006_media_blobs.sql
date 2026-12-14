CREATE TABLE "media_blobs" (
	"key" text PRIMARY KEY NOT NULL,
	"body" "bytea" NOT NULL,
	"content_type" text NOT NULL,
	"state" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_blobs_state_valid" CHECK ("media_blobs"."state" in ('attached', 'unattached'))
);
--> statement-breakpoint
CREATE INDEX "media_blobs_state_created_at_idx" ON "media_blobs" USING btree ("state","created_at");