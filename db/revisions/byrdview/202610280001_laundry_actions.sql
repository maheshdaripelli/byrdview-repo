-- Successor draft. Not part of any unit manifest.
-- Do not copy this file into db/migrations/unit4. The unit runners reject an extra file,
-- and applying it on the synthetic verification database fails the catalog assertions.
-- Apply it only on a product database that already has Units 2–4.
--
-- MARK_UNAVAILABLE records that a machine was taken off the floor.
-- RECORD_CREDIT records an amount for the owner to send. It does not charge a card.
-- The sealed port accept_authorized_action_intent_v1 still raises FB_U4_INTENT_UNSUPPORTED_CODE
-- for these codes, and it still requires the simulator capability, purpose, and result.
-- Product rows live in byrdview.ledger_entry until that port is replaced in a reviewed revision.

DO $$
BEGIN
  IF to_regclass('freebyrd_action_ledger_delivery.controlled_action') IS NULL THEN
    RAISE EXCEPTION 'Apply Units 2-4 before 202610280001_laundry_actions';
  END IF;
END $$;

ALTER TABLE freebyrd_action_ledger_delivery.controlled_action
  DROP CONSTRAINT IF EXISTS controlled_action_action_code_check;

ALTER TABLE freebyrd_action_ledger_delivery.controlled_action
  ADD CONSTRAINT controlled_action_action_code_check
  CHECK (action_code IN (
    'U4_SYNTHETIC_LOCAL_ACTION',
    'U4_SYNTHETIC_LOCAL_FOLLOW_UP',
    'MARK_UNAVAILABLE',
    'RECORD_CREDIT'
  ));
