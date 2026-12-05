-- The question of the form a personal document answers (a question of kind «file»): null for those uploaded from Documenti.
ALTER TABLE "personal_documents" ADD COLUMN "form_question" text;