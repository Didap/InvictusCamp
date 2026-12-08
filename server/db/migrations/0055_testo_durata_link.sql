-- From this release a confirmation link lasts 7 days and a reset link 24 hours (LINK_VALIDITY_HOURS). The texts saved
-- in Comunicazioni › Automatiche that still give the old durations are brought in line, with a row in the activity
-- log as when an administrator saves them. Only that sentence changes. On 8 December 2026 the confirmation email of
-- production said «Il link vale 48 ore.».
WITH "changed" AS (
  UPDATE "automatic_emails"
  SET
    "texts" = jsonb_set(
      "texts",
      '{body}',
      to_jsonb(
        replace(
          replace("texts" ->> 'body', 'Il link vale 48 ore.', 'Il link vale 7 giorni.'),
          'Il link vale un’ora.',
          'Il link vale 24 ore.'
        )
      )
    ),
    "updated_at" = now()
  WHERE "key" IN ('auth.verify_email', 'auth.reset_password')
    AND ("texts" ->> 'body' LIKE '%Il link vale 48 ore.%' OR "texts" ->> 'body' LIKE '%Il link vale un’ora.%')
  RETURNING "key"
)
INSERT INTO "audit_log" ("action", "entity_type", "data")
SELECT 'email.texts', 'automatic_email', jsonb_build_object('key', "key", 'reason', 'durata del link allineata alla coda delle email')
FROM "changed";
