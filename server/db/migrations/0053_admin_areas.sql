-- The areas of the administration (docs/spec.md 3.18). Every admin of today starts with the general area: nothing
-- changes until the general area assigns others. Resources, messages, templates and emails get the area they belong
-- to, by the rules of server/domain/admin-areas.ts.
ALTER TABLE "users" ADD COLUMN "admin_areas" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
UPDATE "users" SET "admin_areas" = '{general}' WHERE "role" = 'admin';--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_admin_areas" CHECK (case when "users"."role" = 'admin' then cardinality("users"."admin_areas") > 0 and "users"."admin_areas" <@ array['general', 'family', 'volunteer', 'training']::text[] and (cardinality("users"."admin_areas") = 1 or not 'general' = any("users"."admin_areas")) else cardinality("users"."admin_areas") = 0 end);--> statement-breakpoint
-- Resources: a release to the families, a personal sheet to the team of its person, the others by who sees them; a
-- resource only for who it is assigned to by its live requests (all of families, all of the v-team, or general).
ALTER TABLE "documents" ADD COLUMN "area" text;--> statement-breakpoint
UPDATE "documents" d SET "area" = CASE
  WHEN d.family_id IS NOT NULL THEN 'family'
  WHEN d.staff_user_id IS NOT NULL THEN coalesce(
    (SELECT CASE WHEN sp.team = 'volunteer' THEN 'volunteer' ELSE 'general' END FROM staff_profiles sp WHERE sp.user_id = d.staff_user_id),
    'general')
  WHEN d.visibility = 'family' THEN 'family'
  WHEN d.visibility = 'volunteer' THEN 'volunteer'
  WHEN d.visibility IS NOT NULL THEN 'general'
  WHEN EXISTS (SELECT 1 FROM camp_sessions s WHERE s.contract_document_id = d.id) THEN 'general'
  ELSE (
    SELECT CASE
      WHEN count(*) = 0 THEN 'general'
      WHEN bool_and(r.member_id IS NOT NULL OR coalesce(u.role = 'family', false)) THEN 'family'
      WHEN bool_and(coalesce(u.role = 'staff' AND sp.team = 'volunteer', false)) THEN 'volunteer'
      ELSE 'general'
    END
    FROM signature_requests r
    LEFT JOIN users u ON u.id = r.user_id
    LEFT JOIN staff_profiles sp ON sp.user_id = r.user_id
    WHERE r.document_id = d.id AND r.status <> 'cancelled')
END;--> statement-breakpoint
ALTER TABLE "documents" ALTER COLUMN "area" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_area" CHECK ("documents"."area" in ('general', 'family', 'volunteer'));--> statement-breakpoint
-- Messages, as if the general area wrote them all: to families only `family`, to the v-team only `volunteer`.
ALTER TABLE "communications" ADD COLUMN "area" text;--> statement-breakpoint
UPDATE "communications" c SET "area" = CASE c.audience->>'type'
  WHEN 'all_families' THEN 'family'
  WHEN 'session_families' THEN 'family'
  WHEN 'session_staff' THEN CASE WHEN c.audience->'teams' = '["volunteer"]'::jsonb THEN 'volunteer' ELSE 'general' END
  WHEN 'contacts' THEN CASE
    WHEN jsonb_array_length(coalesce(c.audience->'groupIds', '[]'::jsonb)) > 0
      OR jsonb_array_length(coalesce(c.audience->'contactIds', '[]'::jsonb)) > 0 THEN 'general'
    WHEN c.audience->'kinds' = '["family"]'::jsonb THEN 'family'
    WHEN c.audience->'kinds' = '["volunteer"]'::jsonb THEN 'volunteer'
    ELSE 'general'
  END
  WHEN 'users' THEN (
    SELECT CASE
      WHEN count(*) = 0 THEN 'general'
      WHEN bool_and(u.role = 'family') THEN 'family'
      WHEN bool_and(coalesce(u.role = 'staff' AND sp.team = 'volunteer', false)) THEN 'volunteer'
      ELSE 'general'
    END
    FROM jsonb_array_elements_text(c.audience->'userIds') AS ids(id)
    JOIN users u ON u.id = ids.id::uuid
    LEFT JOIN staff_profiles sp ON sp.user_id = u.id)
  ELSE 'general'
END;--> statement-breakpoint
ALTER TABLE "communications" ALTER COLUMN "area" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "communications" ADD CONSTRAINT "communications_area" CHECK ("communications"."area" in ('general', 'family', 'volunteer', 'training'));--> statement-breakpoint
ALTER TABLE "message_templates" ADD COLUMN "area" text DEFAULT 'general' NOT NULL;--> statement-breakpoint
ALTER TABLE "message_templates" ALTER COLUMN "area" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "message_templates" ADD CONSTRAINT "message_templates_area" CHECK ("message_templates"."area" in ('general', 'family', 'volunteer', 'training'));--> statement-breakpoint
-- Emails: the area of their message, otherwise of the account, otherwise of the contact; the emails of the families
-- and of who signs a release without an account to the families; the rest to the general area.
ALTER TABLE "email_log" ADD COLUMN "area" text DEFAULT 'general' NOT NULL;--> statement-breakpoint
UPDATE "email_log" e SET "area" = coalesce(
  (SELECT c.area FROM communications c WHERE c.id = e.communication_id),
  (SELECT CASE WHEN u.role = 'family' THEN 'family' WHEN u.role = 'staff' AND sp.team = 'volunteer' THEN 'volunteer' ELSE 'general' END
    FROM users u LEFT JOIN staff_profiles sp ON sp.user_id = u.id WHERE u.id = e.to_user_id),
  (SELECT CASE k.kind WHEN 'family' THEN 'family' WHEN 'volunteer' THEN 'volunteer' ELSE 'general' END
    FROM contacts k WHERE k.id = e.contact_id),
  CASE
    WHEN e.template LIKE 'session.%' OR e.template LIKE 'family.%' OR e.template LIKE 'release.%' THEN 'family'
    WHEN e.to_user_id IS NULL AND (e.template LIKE 'signature.%' OR e.template LIKE 'document.%') THEN 'family'
  END,
  'general');--> statement-breakpoint
CREATE INDEX "email_log_area_idx" ON "email_log" USING btree ("area","created_at");--> statement-breakpoint
ALTER TABLE "email_log" ADD CONSTRAINT "email_log_area" CHECK ("email_log"."area" in ('general', 'family', 'volunteer', 'training'));
