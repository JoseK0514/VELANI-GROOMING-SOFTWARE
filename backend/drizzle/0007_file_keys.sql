ALTER TABLE "agreement_signatures" ADD CONSTRAINT "agreement_signatures_file_key" UNIQUE("business_id","file_key");--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_file_key" UNIQUE("business_id","file_key");--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_file_key" UNIQUE("business_id","file_key");