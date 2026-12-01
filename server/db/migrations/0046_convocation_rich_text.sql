-- The message of a convocation is formatted now, as the automatic emails are since 0045: the plain ones become
-- paragraphs, one without words goes.
UPDATE "session_staff" SET "message" = (
	SELECT CASE WHEN plain <> '' THEN '<p>' || regexp_replace(
		regexp_replace(plain, '[ \t]*\n[ \t]*\n\s*', '</p><p>', 'g'), '[ \t]*\n', '<br>', 'g') || '</p>' END
	FROM (SELECT btrim(regexp_replace(
		replace(replace(replace("message", '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
		'\r\n?|\u2028|\u2029', E'\n', 'g'), E' \t\n') AS plain) AS t
) WHERE "message" IS NOT NULL;
