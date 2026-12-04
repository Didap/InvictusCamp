CREATE TABLE "lodging_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lodging_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"caption" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lodging_photos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "camp_sessions" ADD COLUMN "lodgings_shared_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "lodging_photos" ADD CONSTRAINT "lodging_photos_lodging_id_lodgings_id_fk" FOREIGN KEY ("lodging_id") REFERENCES "public"."lodgings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lodging_photos" ADD CONSTRAINT "lodging_photos_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lodging_photos_lodging_idx" ON "lodging_photos" USING btree ("lodging_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "lodging_photos_file_key" ON "lodging_photos" USING btree ("file_id");