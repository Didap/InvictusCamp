CREATE TABLE "family_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"color" text DEFAULT 'neutral' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "family_tags_color" CHECK ("family_tags"."color" in ('neutral', 'info', 'success', 'warning', 'error', 'secondary'))
);
--> statement-breakpoint
ALTER TABLE "families" ADD COLUMN "tags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "family_tags_name_key" ON "family_tags" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "family_tags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- The two lists of the camp's sheet (14/12/2026): the families are tagged by scripts/tag-families.mjs.
INSERT INTO "family_tags" ("name", "color", "position") VALUES
	('Già venuta', 'success', 0),
	('Inserita e non più venuta', 'warning', 1);
