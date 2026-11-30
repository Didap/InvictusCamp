CREATE TABLE "document_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"viewed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "document_views" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "documents" ALTER COLUMN "file_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "url" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "visibility" text;--> statement-breakpoint
-- The resources there were are seen by both teams.
UPDATE "documents" SET "visibility" = 'both' WHERE "staff_resource" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "document_views" ADD CONSTRAINT "document_views_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_views" ADD CONSTRAINT "document_views_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_views_document_idx" ON "document_views" USING btree ("document_id","user_id","viewed_at");--> statement-breakpoint
CREATE INDEX "document_views_user_idx" ON "document_views" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_source" CHECK (("documents"."file_id" is null) <> ("documents"."url" is null));--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_link" CHECK ("documents"."url" is null or ("documents"."url" ~ '^https?://' and not "documents"."requires_signature"));--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_visibility" CHECK (("documents"."visibility" is null) = ("documents"."staff_resource" is null) and ("documents"."visibility" is null or ("documents"."visibility" in ('both', 'staff', 'volunteer') and "documents"."family_id" is null and "documents"."staff_user_id" is null)));