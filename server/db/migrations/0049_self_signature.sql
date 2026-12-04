ALTER TABLE "signature_requests" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD COLUMN "member_id" uuid;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_member_id_family_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."family_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "signature_requests_member_document_key" ON "signature_requests" USING btree ("member_id","document_id") WHERE "signature_requests"."member_id" is not null;--> statement-breakpoint
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_signer" CHECK (("signature_requests"."user_id" is null) <> ("signature_requests"."member_id" is null));