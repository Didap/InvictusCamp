DROP INDEX "staff_roles_name_key";--> statement-breakpoint
ALTER TABLE "staff_roles" ADD COLUMN "team" text DEFAULT 'staff' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "staff_roles_name_key" ON "staff_roles" USING btree ("team",lower("name"));--> statement-breakpoint
ALTER TABLE "staff_roles" ADD CONSTRAINT "staff_roles_team" CHECK ("staff_roles"."team" in ('staff', 'volunteer'));--> statement-breakpoint
-- The only role of the v-team (30/11/2026: the v-team is never «Responsabile», at most «V-team tecnico»). A role the
-- administration already created with this name becomes it.
UPDATE "staff_roles" SET "team" = 'volunteer' WHERE lower("name") = 'v-team tecnico';--> statement-breakpoint
INSERT INTO "staff_roles" ("id", "name", "team", "position")
	SELECT 'volunteer_technical', 'V-team tecnico', 'volunteer', (SELECT coalesce(max("position"), -1) + 1 FROM "staff_roles")
	WHERE NOT EXISTS (SELECT 1 FROM "staff_roles" WHERE "team" = 'volunteer');--> statement-breakpoint
-- Every person keeps only the roles of their team.
UPDATE "staff_profiles" p SET "roles" = coalesce((
	SELECT jsonb_agg(held."id" ORDER BY held."place")
	FROM jsonb_array_elements_text(p."roles") WITH ORDINALITY AS held("id", "place")
	JOIN "staff_roles" r ON r."id" = held."id" AND r."team" = p."team"
), '[]'::jsonb)
WHERE EXISTS (
	SELECT 1 FROM jsonb_array_elements_text(p."roles") AS held("id")
	JOIN "staff_roles" r ON r."id" = held."id" AND r."team" <> p."team"
);--> statement-breakpoint
-- So do their convocations in the sessions still open, where the v-team leads no activity group.
UPDATE "session_staff" c SET "role" = NULL
FROM "staff_profiles" p, "staff_roles" r, "camp_sessions" s
WHERE p."user_id" = c."user_id" AND r."id" = c."role" AND r."team" <> p."team"
	AND s."id" = c."session_id" AND s."status" NOT IN ('completed', 'cancelled');--> statement-breakpoint
UPDATE "session_staff" c SET "activity_group" = NULL
FROM "staff_profiles" p, "camp_sessions" s
WHERE p."user_id" = c."user_id" AND p."team" = 'volunteer' AND c."activity_group" IS NOT NULL
	AND s."id" = c."session_id" AND s."status" NOT IN ('completed', 'cancelled');
