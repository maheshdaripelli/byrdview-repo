-- Successor draft. Not part of any unit manifest.
-- Do not copy this file into db/migrations/unit5. The unit runners reject an extra file.
-- Apply it only on a product database that already has Unit 5.
--
-- CAMERA_WEBHOOK is the source for a camera alert that already arrived as
-- { source: CAMERA, kind, subject }. It does not pull video and it does not accept generic motion.
-- capture_raw_ingress_v1 still returns SOURCE_KIND_NOT_EXECUTABLE unless source_kind is LOCAL_SYNTHETIC.
-- The product keeps accepting camera alerts in byrdview until that port allows CAMERA_WEBHOOK.

DO $$
BEGIN
  IF to_regclass('freebyrd_evidence_audit.raw_evidence_reference') IS NULL
     OR to_regclass('freebyrd_event_ingress_normalization.ingress_lineage') IS NULL THEN
    RAISE EXCEPTION 'Apply Unit 5 before 202610280002_camera_webhook_source';
  END IF;
END $$;

ALTER TABLE freebyrd_evidence_audit.raw_evidence_reference
  DROP CONSTRAINT IF EXISTS raw_evidence_reference_source_kind_check;

ALTER TABLE freebyrd_evidence_audit.raw_evidence_reference
  ADD CONSTRAINT raw_evidence_reference_source_kind_check
  CHECK (source_kind IN ('LOCAL_SYNTHETIC', 'FUTURE_ADAPTER', 'CAMERA_WEBHOOK'));

ALTER TABLE freebyrd_event_ingress_normalization.ingress_lineage
  DROP CONSTRAINT IF EXISTS ingress_lineage_source_kind_check;

ALTER TABLE freebyrd_event_ingress_normalization.ingress_lineage
  ADD CONSTRAINT ingress_lineage_source_kind_check
  CHECK (source_kind IN ('LOCAL_SYNTHETIC', 'FUTURE_ADAPTER', 'CAMERA_WEBHOOK'));
