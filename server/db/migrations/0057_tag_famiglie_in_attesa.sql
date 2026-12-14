CREATE TABLE "family_tag_emails" (
	"email" text NOT NULL,
	"tag_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "family_tag_emails_email_tag_id_pk" PRIMARY KEY("email","tag_id")
);
--> statement-breakpoint
ALTER TABLE "family_tag_emails" ADD CONSTRAINT "family_tag_emails_tag_id_family_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."family_tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "family_tag_emails" ENABLE ROW LEVEL SECURITY;
