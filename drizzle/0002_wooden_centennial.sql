CREATE TABLE "desktop_login_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"poll_token_hash" text NOT NULL,
	"device_id" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"user_id" text,
	"payload" text,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "desktop_login_sessions_poll_token_hash_unique" UNIQUE("poll_token_hash")
);
--> statement-breakpoint
ALTER TABLE "desktop_login_sessions" ADD CONSTRAINT "desktop_login_sessions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;