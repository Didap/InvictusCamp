-- The body and the closing of the automatic emails the administration changed are formatted now, as the messages
-- are since 0044: their plain texts become paragraphs.
UPDATE "automatic_emails" SET "texts" = "texts" || jsonb_build_object(
	'body', (
		SELECT CASE WHEN plain = '' THEN '' ELSE '<p>' || regexp_replace(
			regexp_replace(plain, '[ \t]*\n[ \t]*\n\s*', '</p><p>', 'g'), '[ \t]*\n', '<br>', 'g') || '</p>' END
		FROM (SELECT btrim(regexp_replace(
			replace(replace(replace("texts"->>'body', '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
			'\r\n?|\u2028|\u2029', E'\n', 'g'), E' \t\n') AS plain) AS t
	),
	'after', (
		SELECT CASE WHEN plain = '' THEN '' ELSE '<p>' || regexp_replace(
			regexp_replace(plain, '[ \t]*\n[ \t]*\n\s*', '</p><p>', 'g'), '[ \t]*\n', '<br>', 'g') || '</p>' END
		FROM (SELECT btrim(regexp_replace(
			replace(replace(replace("texts"->>'after', '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
			'\r\n?|\u2028|\u2029', E'\n', 'g'), E' \t\n') AS plain) AS t
	)
) WHERE "texts" IS NOT NULL;
