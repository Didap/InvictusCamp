ALTER TABLE "documents" ADD COLUMN "member_id" uuid;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_member_id_family_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."family_members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "documents_member_release_key" ON "documents" USING btree ("member_id") WHERE "documents"."archived_at" is null;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_member" CHECK ("documents"."member_id" is null or "documents"."family_id" is not null);