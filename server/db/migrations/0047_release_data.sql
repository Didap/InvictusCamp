ALTER TABLE "family_members" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "family_members" ADD COLUMN "birth_place" text;--> statement-breakpoint
ALTER TABLE "family_members" ADD COLUMN "fiscal_code" text;--> statement-breakpoint
ALTER TABLE "family_members" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "family_members" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "family_members" ADD COLUMN "under_guardianship" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "family_members" ADD CONSTRAINT "family_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "family_members" ADD CONSTRAINT "family_members_userId_unique" UNIQUE("user_id");--> statement-breakpoint
-- The holder's card: the filled-in adult the account was created with (same name, a referent), else the first one.
-- Never an empty card, which the family data form may remove.
UPDATE "family_members" AS m SET "user_id" = h."user_id"
FROM (
  SELECT DISTINCT ON (x."family_id") x."id", f."user_id"
  FROM "family_members" AS x
  JOIN "families" AS f ON f."id" = x."family_id"
  JOIN "users" AS u ON u."id" = f."user_id"
  WHERE x."kind" = 'adult' AND x."filled_at" IS NOT NULL AND x."first_name" IS NOT NULL
  ORDER BY x."family_id",
    (lower(x."first_name") = lower(u."first_name") AND lower(x."last_name") = lower(u."last_name")) DESC NULLS LAST,
    x."is_referent" DESC, x."created_at", x."position"
) AS h
WHERE m."id" = h."id";
