-- The text of a message is formatted now: the HTML of shared/utils/rich-text.ts. What was plain text becomes its
-- paragraphs: blank lines separated them, a single line break stays one.
UPDATE "communications" SET "body" = (
	SELECT CASE WHEN plain = '' THEN '' ELSE '<p>' || regexp_replace(
		regexp_replace(plain, '[ \t]*\n[ \t]*\n\s*', '</p><p>', 'g'), '[ \t]*\n', '<br>', 'g') || '</p>' END
	FROM (SELECT btrim(regexp_replace(
		replace(replace(replace("body", '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
		'\r\n?|\u2028|\u2029', E'\n', 'g'), E' \t\n') AS plain) AS t
);
--> statement-breakpoint
UPDATE "message_templates" SET "body" = (
	SELECT CASE WHEN plain = '' THEN '' ELSE '<p>' || regexp_replace(
		regexp_replace(plain, '[ \t]*\n[ \t]*\n\s*', '</p><p>', 'g'), '[ \t]*\n', '<br>', 'g') || '</p>' END
	FROM (SELECT btrim(regexp_replace(
		replace(replace(replace("body", '&', '&amp;'), '<', '&lt;'), '>', '&gt;'),
		'\r\n?|\u2028|\u2029', E'\n', 'g'), E' \t\n') AS plain) AS t
);
