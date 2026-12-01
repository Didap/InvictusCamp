CREATE TABLE "mailing_opt_outs" (
	"email" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mailing_opt_outs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "email_log" ADD COLUMN "contact_id" uuid;--> statement-breakpoint
ALTER TABLE "email_log" ADD CONSTRAINT "email_log_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_log_contact_idx" ON "email_log" USING btree ("contact_id");--> statement-breakpoint
-- The messages written in the dashboard now go to the contacts: the accounts already open enter the registry, as the
-- next ones do by themselves (server/domain/contacts.ts, enterRegistry): families, and staff and v-team approved.
INSERT INTO "contacts" ("kind", "first_name", "last_name", "email")
SELECT CASE WHEN u."role" = 'family' THEN 'family' ELSE p."team" END, u."first_name", u."last_name", u."email"
FROM "users" u
LEFT JOIN "staff_profiles" p ON p."user_id" = u."id"
WHERE u."status" = 'active'
	AND u."email_verified_at" IS NOT NULL
	AND (u."role" = 'family' OR (u."role" = 'staff' AND p."status" = 'approved'))
ON CONFLICT ("email") DO NOTHING;
