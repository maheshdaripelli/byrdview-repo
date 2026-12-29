import { randomUUID } from "node:crypto";
import { decisionsFrom } from "./decisions.js";

/** Tables and columns for the 18 Nov items that were not built. */
export const GAP_SQL = `
ALTER TABLE byrdview.location
  ADD COLUMN IF NOT EXISTS config_revision integer NOT NULL DEFAULT 1;
ALTER TABLE byrdview.situation
  ADD COLUMN IF NOT EXISTS priority text NOT NULL DEFAULT 'P3';
ALTER TABLE byrdview.situation
  ADD COLUMN IF NOT EXISTS config_revision integer NOT NULL DEFAULT 1;
ALTER TABLE byrdview.staff_role
  ADD COLUMN IF NOT EXISTS principal_id uuid;

CREATE TABLE IF NOT EXISTS byrdview.ladder_notice (
  id uuid PRIMARY KEY,
  location_id uuid NOT NULL,
  situation_id uuid NOT NULL,
  contact text NOT NULL,
  person_key text NOT NULL,
  body text NOT NULL,
  due_at timestamptz NOT NULL,
  planned_due timestamptz NOT NULL,
  delivery text NOT NULL DEFAULT 'NOT_SENT' CHECK (delivery = 'NOT_SENT'),
  quiet_override boolean NOT NULL DEFAULT false,
  stopped boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (situation_id, person_key)
);

CREATE TABLE IF NOT EXISTS byrdview.decision_packet (
  situation_id uuid PRIMARY KEY,
  location_id uuid NOT NULL,
  happened text NOT NULL,
  impact text NOT NULL,
  did text NOT NULL,
  unknowns text NOT NULL,
  options text NOT NULL,
  deadline timestamptz NOT NULL,
  if_no_response text NOT NULL,
  ceiling_cents integer,
  state text NOT NULL CHECK (state IN ('PENDING','AUTHORIZED','EXPIRED','AUTHORITY_CHANGED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS byrdview.written_authorization (
  id uuid PRIMARY KEY,
  situation_id uuid NOT NULL,
  location_id uuid NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS byrdview.work_order (
  situation_id uuid PRIMARY KEY,
  location_id uuid NOT NULL,
  state text NOT NULL CHECK (state = 'UNKNOWN'),
  detail text NOT NULL,
  accepted_at timestamptz,
  deadline timestamptz NOT NULL,
  fallback_note text,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS byrdview.incident_customer (
  situation_id uuid NOT NULL,
  visitor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (situation_id, visitor_id)
);

CREATE TABLE IF NOT EXISTS byrdview.config_draft (
  id uuid PRIMARY KEY,
  location_id uuid NOT NULL,
  code text NOT NULL,
  previous text NOT NULL,
  next text NOT NULL,
  state text NOT NULL CHECK (state IN ('PENDING_CONFIRMATION','APPROVED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS byrdview.config_history (
  id uuid PRIMARY KEY,
  location_id uuid NOT NULL,
  code text NOT NULL,
  previous text NOT NULL,
  next text NOT NULL,
  actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION byrdview.stamp_case_revision() RETURNS trigger
LANGUAGE plpgsql AS $stamp$
DECLARE
  rev integer;
BEGIN
  SELECT config_revision INTO rev FROM byrdview.location WHERE id = NEW.location_id;
  NEW.config_revision := COALESCE(rev, 1);
  IF NEW.priority IS NULL OR NEW.priority = 'P3' THEN
    NEW.priority := CASE NEW.kind
      WHEN 'BAD_ACTOR' THEN 'P0'
      WHEN 'PERSON_PRESENT' THEN 'P0'
      WHEN 'WET_FLOOR' THEN 'P1'
      WHEN 'ACCESS_HELP' THEN 'P1'
      WHEN 'WILL_NOT_START' THEN 'P2'
      WHEN 'CARD_NO_START' THEN 'P2'
      WHEN 'CAMERA_OFFLINE' THEN 'P2'
      ELSE 'P3'
    END;
  END IF;
  RETURN NEW;
END;
$stamp$;

DROP TRIGGER IF EXISTS situation_case_revision ON byrdview.situation;
CREATE TRIGGER situation_case_revision
  BEFORE INSERT ON byrdview.situation
  FOR EACH ROW EXECUTE FUNCTION byrdview.stamp_case_revision();

UPDATE byrdview.situation
   SET priority = CASE kind
     WHEN 'BAD_ACTOR' THEN 'P0'
     WHEN 'PERSON_PRESENT' THEN 'P0'
     WHEN 'WET_FLOOR' THEN 'P1'
     WHEN 'ACCESS_HELP' THEN 'P1'
     WHEN 'WILL_NOT_START' THEN 'P2'
     WHEN 'CARD_NO_START' THEN 'P2'
     WHEN 'CAMERA_OFFLINE' THEN 'P2'
     ELSE priority
   END
 WHERE priority = 'P3'
   AND kind IN (
     'BAD_ACTOR','PERSON_PRESENT','WET_FLOOR','ACCESS_HELP',
     'WILL_NOT_START','CARD_NO_START','CAMERA_OFFLINE'
   );
`;

type Sql = {
  query: (
    text: string,
    values?: unknown[],
  ) => Promise<{ rows: Record<string, unknown>[] }>;
};

export function priorityFor(kind: string): "P0" | "P1" | "P2" | "P3" {
  if (kind === "BAD_ACTOR" || kind === "PERSON_PRESENT") return "P0";
  if (kind === "WET_FLOOR" || kind === "ACCESS_HELP") return "P1";
  if (
    kind === "WILL_NOT_START" ||
    kind === "CARD_NO_START" ||
    kind === "CAMERA_OFFLINE"
  )
    return "P2";
  return "P3";
}

export function machineDayKey(machineId: string, kind: string, at: Date) {
  return `machine-day:${at.toISOString().slice(0, 10)}:${machineId}:${kind}`;
}

const F1 = new Set(["dispatch", "purchase", "disable", "reset"]);

/** Dispatch, purchase, disable, and reset stay approval actions. */
export function refusesF1(patch: Record<string, unknown>) {
  for (const name of F1) {
    if (patch[name] === "F2" || patch[`${name}Class`] === "F2") return true;
  }
  return false;
}

function noticeBody(storeName: string, title: string, situationId: string) {
  return `${storeName}. ${title}. Case ${situationId}. This text was not sent.`;
}

async function placeFacts(client: Sql, locationId: string) {
  const row = await client.query(
    `SELECT name, credit_limit_cents, decisions
       FROM byrdview.location WHERE id = $1`,
    [locationId],
  );
  const place = row.rows[0] ?? {};
  const decisions = decisionsFrom(place.decisions);
  return {
    name: typeof place.name === "string" ? place.name : "This store",
    ceiling:
      typeof place.credit_limit_cents === "number"
        ? place.credit_limit_cents
        : null,
    backup: decisions.backupApprover,
    ackMinutes: decisions.ackMinutes,
  };
}

export async function recordLadder(
  client: Sql,
  args: {
    locationId: string;
    situationId: string;
    title: string;
    priority: "P0" | "P1" | "P2" | "P3";
    ownerOnly?: boolean;
  },
) {
  const place = await placeFacts(client, args.locationId);
  const now = new Date();
  const body = noticeBody(place.name, args.title, args.situationId);
  const urgent = args.priority === "P0" || args.priority === "P1";
  const five = new Date(now.getTime() + 5 * 60 * 1000);
  const ten = new Date(now.getTime() + 10 * 60 * 1000);
  const contacts: {
    contact: string;
    person: string;
    due: Date;
    planned: Date;
    line: string;
  }[] =
    args.ownerOnly || !urgent
      ? [
          {
            contact: "owner",
            person: "owner",
            due: now,
            planned: now,
            line: body,
          },
        ]
      : [
          {
            contact: "primary",
            person: "primary",
            due: now,
            planned: now,
            line: `${body} SMS was not sent.`,
          },
          {
            contact: "backup",
            person: place.backup || "backup",
            due: now,
            planned: five,
            line: `${body} Planned for 5 minutes. Pulled forward because the first text was not sent.`,
          },
          {
            contact: "owner",
            person: "owner",
            due: ten,
            planned: ten,
            line: `${body} Planned for 10 minutes.`,
          },
        ];
  const seen = new Set<string>();
  for (const item of contacts) {
    if (seen.has(item.person)) continue;
    seen.add(item.person);
    await client.query(
      `INSERT INTO byrdview.ladder_notice
        (id, location_id, situation_id, contact, person_key, body, due_at, planned_due, quiet_override)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (situation_id, person_key) DO NOTHING`,
      [
        randomUUID(),
        args.locationId,
        args.situationId,
        item.contact,
        item.person,
        item.line,
        item.due,
        item.planned,
        urgent,
      ],
    );
  }
}

export async function recordPacket(
  client: Sql,
  args: {
    locationId: string;
    situationId: string;
    title: string;
    text: string;
  },
) {
  const place = await placeFacts(client, args.locationId);
  const deadline = new Date(Date.now() + place.ackMinutes * 60 * 1000);
  await client.query(
    `INSERT INTO byrdview.decision_packet
      (situation_id, location_id, happened, impact, did, unknowns, options,
       deadline, if_no_response, ceiling_cents, state)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'PENDING')
     ON CONFLICT (situation_id) DO NOTHING`,
    [
      args.situationId,
      args.locationId,
      `${args.title}. ${args.text}`.slice(0, 500),
      "Someone at this store is waiting on this case. Harm is not verified.",
      "The case was recorded. No text was sent, the lock did not move, and no money was sent.",
      "Whether a machine failed, a person was at the door, or a charge was wrong is not verified.",
      "Agree to look, or leave the case open.",
      deadline,
      "If nobody responds, the case stays open. Nobody is sent. No money is sent. Nothing is verified.",
      place.ceiling,
    ],
  );
}

export async function rememberCustomer(
  client: Sql,
  situationId: string,
  visitorId: string,
) {
  const inserted = await client.query(
    `INSERT INTO byrdview.incident_customer (situation_id, visitor_id)
     VALUES ($1, $2)
     ON CONFLICT DO NOTHING
     RETURNING visitor_id`,
    [situationId, visitorId],
  );
  const count = await client.query(
    `SELECT count(*)::int AS n FROM byrdview.incident_customer WHERE situation_id = $1`,
    [situationId],
  );
  return {
    added: inserted.rows.length > 0,
    reporters: Number(count.rows[0]?.n ?? 0),
  };
}

export async function dispatchOnce(
  client: Sql,
  locationId: string,
  situationId: string,
) {
  await client.query(
    `INSERT INTO byrdview.work_order
      (situation_id, location_id, state, detail, deadline)
     VALUES ($1, $2, 'UNKNOWN', $3, now() + interval '60 minutes')
     ON CONFLICT (situation_id) DO NOTHING`,
    [
      situationId,
      locationId,
      "Vendor timeout stand-in. This work order was not sent again. The incident stays open.",
    ],
  );
  const row = await client.query(
    `SELECT situation_id, state, detail FROM byrdview.work_order WHERE situation_id = $1`,
    [situationId],
  );
  return {
    situationId,
    state: "UNKNOWN" as const,
    detail: String(row.rows[0]?.detail ?? ""),
    resent: false as const,
    completed: false as const,
  };
}

export async function markSuspected(
  client: Sql,
  args: {
    locationId: string;
    situationId: string;
    title: string;
  },
) {
  await client.query(
    `UPDATE byrdview.situation
        SET route = 'OWNER',
            title = CASE
              WHEN title LIKE '%suspected out of service%' THEN title
              ELSE title || ' · suspected out of service'
            END,
            reason = $2
      WHERE id = $1`,
    [
      args.situationId,
      "Two different customers reported this machine today. It is suspected out of service. That is not a verified failure. One owner notice was recorded and not sent.",
    ],
  );
  await recordLadder(client, {
    locationId: args.locationId,
    situationId: args.situationId,
    title: `${args.title} · suspected out of service`,
    priority: "P2",
    ownerOnly: true,
  });
  await recordPacket(client, {
    locationId: args.locationId,
    situationId: args.situationId,
    title: args.title,
    text: "Two different customers reported this machine today.",
  });
  await dispatchOnce(client, args.locationId, args.situationId);
}

export async function reopenMachineIncident(
  client: Sql,
  args: {
    locationId: string;
    machineId: string;
    kind: string;
    visitorId: string;
    text: string;
  },
) {
  const prior = await client.query(
    `SELECT id, customer_token
       FROM byrdview.situation
      WHERE location_id = $1 AND machine_id = $2 AND kind = $3
        AND status = 'CLOSED' AND closed_at > now() - interval '7 days'
        AND customer_token IS NOT NULL
      ORDER BY closed_at DESC
      LIMIT 1
      FOR UPDATE`,
    [args.locationId, args.machineId, args.kind],
  );
  const row = prior.rows[0];
  if (!row || typeof row.id !== "string" || typeof row.customer_token !== "string")
    return null;
  await client.query(
    `UPDATE byrdview.situation
        SET status = 'OPEN', closed_at = NULL, closed_by = NULL
      WHERE id = $1`,
    [row.id],
  );
  await client.query(
    `UPDATE byrdview.journey SET closure = NULL WHERE situation_id = $1`,
    [row.id],
  );
  await client.query(
    `INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
     VALUES ($1, $2, 'SYSTEM', $3, now())`,
    [
      randomUUID(),
      row.id,
      "Reopened because it happened again within 7 days. Earlier history is still on this case.",
    ],
  );
  await client.query(
    `INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
     VALUES ($1, $2, 'CUSTOMER', $3, now())`,
    [randomUUID(), row.id, args.text],
  );
  await rememberCustomer(client, row.id, args.visitorId);
  return { id: row.id, token: row.customer_token };
}

export async function gateApproval(
  client: Sql,
  locationId: string,
  situationId: string,
): Promise<"OK" | "EXPIRED" | "AUTHORITY_CHANGED"> {
  const packet = await client.query(
    `SELECT deadline, ceiling_cents, state
       FROM byrdview.decision_packet
      WHERE situation_id = $1 AND location_id = $2
      FOR UPDATE`,
    [situationId, locationId],
  );
  const row = packet.rows[0];
  if (!row || row.state !== "PENDING") return "OK";
  const deadline = row.deadline instanceof Date ? row.deadline : new Date(String(row.deadline));
  if (deadline.getTime() < Date.now()) {
    await client.query(
      `UPDATE byrdview.decision_packet
          SET state = 'EXPIRED'
        WHERE situation_id = $1 AND state = 'PENDING'`,
      [situationId],
    );
    return "EXPIRED";
  }
  const limit = await client.query(
    `SELECT credit_limit_cents FROM byrdview.location WHERE id = $1`,
    [locationId],
  );
  const rawCurrent = limit.rows[0]?.credit_limit_cents;
  const rawCeiling = row.ceiling_cents;
  if (rawCeiling == null || rawCurrent == null) return "OK";
  const current = Number(rawCurrent);
  const ceiling = Number(rawCeiling);
  if (
    Number.isFinite(ceiling) &&
    Number.isFinite(current) &&
    ceiling !== current
  ) {
    await client.query(
      `UPDATE byrdview.decision_packet
          SET state = 'AUTHORITY_CHANGED'
        WHERE situation_id = $1 AND state = 'PENDING'`,
      [situationId],
    );
    return "AUTHORITY_CHANGED";
  }
  return "OK";
}

export async function writeAuthorization(
  client: Sql,
  locationId: string,
  situationId: string,
  body: string,
) {
  await client.query(
    `INSERT INTO byrdview.written_authorization
      (id, situation_id, location_id, body)
     VALUES ($1,$2,$3,$4)`,
    [randomUUID(), situationId, locationId, body],
  );
  await client.query(
    `UPDATE byrdview.decision_packet
        SET state = 'AUTHORIZED'
      WHERE situation_id = $1 AND state = 'PENDING'`,
    [situationId],
  );
}
