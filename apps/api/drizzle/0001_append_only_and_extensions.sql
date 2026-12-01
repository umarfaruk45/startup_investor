-- Append-only tables (ADR-011, ADR-014): rows can be added, never changed or removed.
CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER events_append_only BEFORE UPDATE OR DELETE ON events FOR EACH ROW EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
-- Vector search indexes (ADR-004).
CREATE INDEX startups_embedding_hnsw ON startups USING hnsw (embedding vector_cosine_ops);
--> statement-breakpoint
CREATE INDEX investors_embedding_hnsw ON investors USING hnsw (embedding vector_cosine_ops);
--> statement-breakpoint
-- Money is never negative.
ALTER TABLE invoices ADD CONSTRAINT invoices_amount_nonneg CHECK (amount_minor >= 0);
--> statement-breakpoint
ALTER TABLE payments ADD CONSTRAINT payments_amount_nonneg CHECK (amount_minor >= 0);
--> statement-breakpoint
ALTER TABLE deal_participations ADD CONSTRAINT participations_amount_nonneg CHECK (amount_minor >= 0);
