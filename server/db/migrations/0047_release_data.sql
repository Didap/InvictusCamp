ALTER TABLE "family_members" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "family_members" ADD COLUMN "birth_place" text;--> statement-breakpoint
ALTER TABLE "family_members" ADD COLUMN "fiscal_code" text;--> statement-breakpoint
ALTER TABLE "family_members" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "family_members" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "family_members" ADD COLUMN "under_guardianship" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "family_members" ADD CONSTRAINT "family_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "family_members" ADD CONSTRAINT "family_members_userId_unique" UNIQUE("user_id");--> statement-breakpoint
-- The holder's card: the adult the account was created with (same name, a referent), else the first adult.
UPDATE "family_members" AS m SET "user_id" = f."user_id"
FROM "families" AS f
WHERE m."id" = (
  SELECT x."id" FROM "family_members" AS x JOIN "users" AS u ON u."id" = f."user_id"
  WHERE x."family_id" = f."id" AND x."kind" = 'adult'
  ORDER BY (lower(x."first_name") = lower(u."first_name") AND lower(x."last_name") = lower(u."last_name")) DESC NULLS LAST,
    x."is_referent" DESC, x."created_at", x."position"
  LIMIT 1
);
