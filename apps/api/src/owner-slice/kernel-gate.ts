import type { Pool } from "pg";

/** True when this database has the Unit 5 raw-evidence port. Practice can file there. A live camera cannot. */
export async function evidenceGatePresent(pool: Pool) {
  const result = await pool.query<{ present: boolean }>(
    `SELECT EXISTS (
       SELECT 1
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'freebyrd_event_ingress_normalization'
          AND p.proname = 'capture_raw_ingress_v1'
     ) AS present`,
  );
  return result.rows[0]?.present === true;
}

export function evidenceGateLine(present: boolean) {
  return present
    ? "Unit 5 evidence gate is on this database."
    : "Unit 5 evidence gate is not on this database. Practice alerts stay in the duty console.";
}
