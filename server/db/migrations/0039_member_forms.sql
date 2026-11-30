-- The cards of the members have three forms, one per group of the composition (30/11/2026). Each starts from the one
-- the administration had saved, which `upgradeForm` (shared/content/forms.ts) reduces to what its group saw. The old
-- row stays, for the version of the app still running while this one starts; nothing reads it afterwards.
INSERT INTO "questionnaires" ("key", "content", "revision", "updated_by", "created_at", "updated_at")
	SELECT forms."key", q."content", q."revision", q."updated_by", q."created_at", q."updated_at"
	FROM "questionnaires" q
	CROSS JOIN (VALUES ('adults'), ('youngWithCondition'), ('youngWithoutCondition')) AS forms("key")
	WHERE q."key" = 'member'
	ON CONFLICT ("key") DO NOTHING;
