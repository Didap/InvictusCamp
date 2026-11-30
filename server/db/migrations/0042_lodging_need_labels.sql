-- In the saved form of the families the options of «Esigenze per l’alloggio» (accommodationNeeds) had their labels rewritten
-- to change their order (30/11/2026): each id, which the lodgings read and the answers keep, was left with the name of
-- another, and who asked for the bathroom without barriers was read as asking for the kitchen. Each option takes the id
-- its label is the name of, in the order they are: the families read the same list. The answers stay as they are. Only
-- where the three are exchanged like this; the audit keeps the form before, as a save does.
INSERT INTO "audit_log" ("action", "entity_type", "data")
	SELECT 'family_form.update', 'questionnaire', jsonb_build_object(
		'key', "key",
		'revision', "revision" + 1,
		'added', '[]'::jsonb,
		'removed', '[]'::jsonb,
		'changed', '["accommodationNeeds"]'::jsonb,
		'previous', "content" -> 'sections',
		'previousTexts', "content" -> 'texts',
		'migration', '0042_lodging_need_labels'
	)
	FROM "questionnaires"
	WHERE "key" = 'family' AND "content" @> '{"sections": [{"questions": [{"id": "accommodationNeeds", "options": [
		{"id": "Cucina", "label": "Bagno senza barriere architettoniche"},
		{"id": "Bagno senza barriere architettoniche", "label": "Microonde"},
		{"id": "Microonde", "label": "Cucina"}
	]}]}]}';
--> statement-breakpoint
UPDATE "questionnaires" SET
	"content" = jsonb_set("content", '{sections}', (
		SELECT jsonb_agg(jsonb_set(s."section", '{questions}', (
			SELECT coalesce(jsonb_agg(
				CASE WHEN q."question" ->> 'id' = 'accommodationNeeds'
					THEN jsonb_set(q."question", '{options}', (
						SELECT jsonb_agg(
							CASE WHEN o."option" ->> 'id' IN ('Cucina', 'Bagno senza barriere architettoniche', 'Microonde')
								THEN jsonb_set(o."option", '{id}', o."option" -> 'label')
								ELSE o."option"
							END ORDER BY o."n")
						FROM jsonb_array_elements(q."question" -> 'options') WITH ORDINALITY AS o("option", "n")))
					ELSE q."question"
				END ORDER BY q."n"), '[]'::jsonb)
			FROM jsonb_array_elements(s."section" -> 'questions') WITH ORDINALITY AS q("question", "n"))) ORDER BY s."n")
		FROM jsonb_array_elements("content" -> 'sections') WITH ORDINALITY AS s("section", "n"))),
	"revision" = "revision" + 1,
	"updated_at" = now()
	WHERE "key" = 'family' AND "content" @> '{"sections": [{"questions": [{"id": "accommodationNeeds", "options": [
		{"id": "Cucina", "label": "Bagno senza barriere architettoniche"},
		{"id": "Bagno senza barriere architettoniche", "label": "Microonde"},
		{"id": "Microonde", "label": "Cucina"}
	]}]}]}';
