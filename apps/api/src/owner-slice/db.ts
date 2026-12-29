import {
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { applyManyStores, installPeopleAndAccess } from "./install-accounts.js";
import {
  isCameraUuid,
  plainLine,
  ruleTitles,
  type CameraAlert,
  type CameraFacts,
} from "./ingress.js";
import type { Bus } from "./bus.js";
import { locationChannel, talkChannel } from "./bus.js";
import { agentReply } from "./agent.js";
import { readStore, type MachineSignalKind } from "./vgm.js";
import {
  DAY_MS,
  HISTORY_DAYS,
  eventsBetween,
  weakMachine,
  worldLine,
} from "./mock-world.js";
import {
  acceptMinutes,
  answerQuestion,
  briefLine,
  composeBrief,
  judgeEvidence,
  type Brief,
  type BriefFacts,
} from "./vgm-follow.js";
import {
  MAX_MACHINES,
  auditLine,
  auditRange,
  cleanReason,
  nextMachineId,
} from "./store-admin.js";
import {
  decisionsFrom,
  withDiary,
  withDrill,
  withPulse,
  type StoreDecisions,
} from "./decisions.js";
import {
  GAP_SQL,
  dispatchOnce,
  gateApproval,
  machineDayKey,
  markSuspected,
  priorityFor,
  recordLadder,
  recordPacket,
  refusesF1,
  rememberCustomer,
  reopenMachineIncident,
  writeAuthorization,
} from "./product-gaps.js";
import { customerTurn } from "./dialogue.js";
import {
  assertChoice,
  cycleCents,
  decideRoute,
  defaultPath,
  doorsOpenAt,
  localMinute,
  normalizeProblem,
  planConfigured,
  SEED_PROBLEMS,
  waitMillis,
} from "./policy.js";
import {
  acceptedPassword,
  hashPassword,
  normalizeEmail,
  normalizeName,
  normalizeAddress,
  slugFromName,
  verifyPassword,
} from "./accounts.js";
import { parseStoreDraft } from "./store.js";
import {
  ACK_LINE,
  AUTHORIZE_LINE,
  CREDIT_LINE,
  DECLINE_LINE,
  LOOK_LINE,
  SERVICE_LINE,
  lookupLine,
  visitKey,
  visitOpening,
  type FollowActor,
  type FollowKind,
  type VisitReport,
} from "./visit.js";
import {
  MOCK_CALLS,
  simulate,
  SOURCES,
  SOURCE_TITLES,
  type SimResult,
  type Source,
} from "./simulate.js";
import {
  SIMULATED_SEAMS,
  seamMeaning,
  type SimulatedSeam,
  type SimulatedState,
} from "./seam.js";
import { DOOR_WINDOW_MS, doorStanding } from "./visitor.js";
import {
  chooseRepeat,
  REPEAT_REFUND_LINE,
  REPEAT_SEEN_LINE,
  type Handling,
} from "./pattern.js";
import {
  StoreError,
  type AcceptResult,
  type Choice,
  type EventSource,
  type Machine,
  type MachineKind,
  type OwnerSettings,
  type ProblemDef,
  type ProblemView,
  type SetAside,
  type Situation,
  type StoreSnapshot,
  type TalkMessage,
  type TalkView,
} from "./types.js";

const ROUND = "11111111-1111-4111-8111-111111111111";
const CEDAR = "22222222-2222-4222-8222-222222222222";

const SCHEMA = `
CREATE SCHEMA IF NOT EXISTS byrdview;

CREATE TABLE IF NOT EXISTS byrdview.schema_version (
  version integer PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS byrdview.location (
  id uuid PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  city text NOT NULL,
  street_address text,
  code_hash text NOT NULL,
  store_open boolean NOT NULL,
  mark_unavailable_allowed boolean NOT NULL,
  credit_limit_cents integer,
  timezone text NOT NULL DEFAULT 'America/Chicago',
  open_minute smallint,
  close_minute smallint,
  hours_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT credit_limit_range CHECK (
    credit_limit_cents IS NULL
    OR (credit_limit_cents >= 0 AND credit_limit_cents <= 1000)
  )
);

CREATE TABLE IF NOT EXISTS byrdview.machine (
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  id text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('WASHER', 'DRYER')),
  status text NOT NULL CHECK (status IN ('AVAILABLE', 'UNAVAILABLE')),
  PRIMARY KEY (location_id, id)
);

CREATE TABLE IF NOT EXISTS byrdview.problem (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  source text NOT NULL CHECK (source IN ('MACHINE', 'POS', 'CAMERA', 'CUSTOM')),
  title text NOT NULL,
  summary text NOT NULL,
  customer_facing boolean NOT NULL,
  self_action text CHECK (self_action IN ('MARK_UNAVAILABLE')),
  safety boolean NOT NULL,
  wait text NOT NULL CHECK (wait IN ('NONE', 'SHORT', 'LONG', 'WHILE_OPEN')),
  system boolean NOT NULL,
  added_by uuid REFERENCES byrdview.location (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT title_len CHECK (char_length(title) BETWEEN 3 AND 80),
  CONSTRAINT summary_len CHECK (char_length(summary) BETWEEN 3 AND 240)
);

CREATE UNIQUE INDEX IF NOT EXISTS problem_title_lower
  ON byrdview.problem (lower(title));

CREATE TABLE IF NOT EXISTS byrdview.selection (
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  problem_id uuid NOT NULL REFERENCES byrdview.problem (id),
  enabled boolean NOT NULL,
  path text NOT NULL CHECK (path IN ('SET_ASIDE', 'SELF', 'MANAGER', 'OWNER')),
  customized boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (location_id, problem_id)
);

CREATE TABLE IF NOT EXISTS byrdview.notice (
  id uuid PRIMARY KEY,
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  problem_id uuid NOT NULL REFERENCES byrdview.problem (id),
  dedupe_key text NOT NULL,
  source text NOT NULL,
  kind text NOT NULL,
  subject text NOT NULL,
  title text NOT NULL,
  reason text NOT NULL,
  steps jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  promote_at timestamptz,
  UNIQUE (location_id, dedupe_key)
);

CREATE TABLE IF NOT EXISTS byrdview.situation (
  id uuid PRIMARY KEY,
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  problem_id uuid NOT NULL REFERENCES byrdview.problem (id),
  dedupe_key text NOT NULL,
  source text NOT NULL,
  kind text NOT NULL,
  subject text NOT NULL,
  title text NOT NULL,
  reason text NOT NULL,
  steps jsonb NOT NULL,
  route text NOT NULL CHECK (route IN ('SELF', 'MANAGER', 'OWNER')),
  status text NOT NULL CHECK (status IN ('OPEN', 'CLOSED')),
  machine_id text,
  machine_name text,
  action text NOT NULL CHECK (action IN ('MARK_UNAVAILABLE', 'NONE')),
  resolution_note text,
  customer_token text UNIQUE,
  opened_at timestamptz NOT NULL,
  closed_at timestamptz,
  closed_by text CHECK (closed_by IN ('OWNER', 'MANAGER'))
);

CREATE UNIQUE INDEX IF NOT EXISTS situation_one_open
  ON byrdview.situation (location_id, dedupe_key)
  WHERE status = 'OPEN';

CREATE INDEX IF NOT EXISTS situation_location_status
  ON byrdview.situation (location_id, status, opened_at DESC);

CREATE TABLE IF NOT EXISTS byrdview.journey (
  situation_id uuid PRIMARY KEY REFERENCES byrdview.situation (id),
  unit text NOT NULL CHECK (unit IN ('ACCESS', 'HELP', 'REPORT', 'REMEDY', 'FOLLOW')),
  customer_report text NOT NULL,
  verified_fact text CHECK (verified_fact IS NULL),
  remedy text NOT NULL CHECK (remedy IN ('NONE', 'PENDING')),
  told_customer text NOT NULL,
  delivery text NOT NULL DEFAULT 'NOT_SENT' CHECK (delivery = 'NOT_SENT'),
  closure text
);

CREATE TABLE IF NOT EXISTS byrdview.conversation (
  situation_id uuid PRIMARY KEY REFERENCES byrdview.situation (id),
  state text NOT NULL CHECK (state IN ('AWAITING', 'CLARIFY', 'RESOLVED', 'ESCALATED', 'CLOSED')),
  updated_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS byrdview.message (
  id uuid PRIMARY KEY,
  situation_id uuid NOT NULL REFERENCES byrdview.situation (id),
  speaker text NOT NULL CHECK (speaker IN ('MANAGER', 'CUSTOMER', 'CUSTOMER_SERVICE', 'OWNER')),
  body text NOT NULL,
  at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS message_situation
  ON byrdview.message (situation_id, at);

CREATE TABLE IF NOT EXISTS byrdview.audit (
  id uuid PRIMARY KEY,
  location_id uuid,
  at timestamptz NOT NULL,
  actor text NOT NULL,
  action text NOT NULL,
  detail jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS byrdview.ledger_entry (
  id uuid PRIMARY KEY,
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  situation_id uuid REFERENCES byrdview.situation (id),
  action_code text NOT NULL CHECK (action_code IN ('MARK_UNAVAILABLE', 'RECORD_CREDIT')),
  amount_cents integer,
  note text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ledger_amount_range CHECK (
    amount_cents IS NULL
    OR (amount_cents >= 0 AND amount_cents <= 20000)
  )
);

CREATE TABLE IF NOT EXISTS byrdview.provider_delivery (
  id uuid PRIMARY KEY,
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  provider text NOT NULL,
  delivery_digest bytea NOT NULL,
  raw_body text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('ISSUE', 'IGNORED')),
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (location_id, provider, delivery_digest),
  CONSTRAINT provider_delivery_name CHECK (provider ~ '^[a-z][a-z0-9_]{1,31}$')
);

CREATE TABLE IF NOT EXISTS byrdview.operational_issue (
  id uuid PRIMARY KEY,
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  issue_key text NOT NULL,
  provider text NOT NULL,
  kind text NOT NULL,
  subject text NOT NULL,
  status text NOT NULL CHECK (status IN ('OPEN', 'DEFERRED', 'ESCALATED')),
  verification text NOT NULL CHECK (verification IN ('UNVERIFIED')),
  mode text NOT NULL CHECK (mode IN ('SHADOW')),
  event_count integer NOT NULL CHECK (event_count > 0),
  opened_at timestamptz NOT NULL DEFAULT now(),
  last_event_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT operational_issue_provider CHECK (provider ~ '^[a-z][a-z0-9_]{1,31}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS operational_issue_one_open
  ON byrdview.operational_issue (location_id, issue_key)
  WHERE status = 'OPEN';

CREATE INDEX IF NOT EXISTS operational_issue_location_recent
  ON byrdview.operational_issue (location_id, status, last_event_at DESC);

CREATE TABLE IF NOT EXISTS byrdview.camera_binding (
  location_id uuid PRIMARY KEY REFERENCES byrdview.location (id),
  tenant_id uuid NOT NULL,
  principal_id uuid NOT NULL,
  provider_connection_id uuid NOT NULL,
  connection_digest bytea NOT NULL,
  connection_version integer NOT NULL,
  mapping_revision_id uuid NOT NULL,
  mapping_digest bytea NOT NULL,
  cursor_id uuid NOT NULL,
  cursor_partition text NOT NULL,
  cursor_version integer NOT NULL,
  next_sequence integer NOT NULL,
  lease_generation integer NOT NULL,
  lease_token_hash bytea NOT NULL
);

CREATE TABLE IF NOT EXISTS byrdview.desk_binding (
  location_id uuid PRIMARY KEY REFERENCES byrdview.location (id),
  tenant_id uuid NOT NULL,
  bundle jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS byrdview.service_question (
  id uuid PRIMARY KEY,
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  situation_id uuid REFERENCES byrdview.situation (id),
  asked_by uuid NOT NULL,
  question_code text NOT NULL,
  state text NOT NULL CHECK (state IN ('PENDING', 'PORT_ABSENT', 'UNKNOWN')),
  refund_posted boolean NOT NULL DEFAULT false CHECK (refund_posted = false),
  port_result text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS byrdview.observation (
  id uuid PRIMARY KEY,
  delivery_id uuid NOT NULL REFERENCES byrdview.provider_delivery (id),
  issue_id uuid NOT NULL REFERENCES byrdview.operational_issue (id),
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  provider text NOT NULL,
  kind text NOT NULL,
  subject text NOT NULL,
  observed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT observation_provider CHECK (provider ~ '^[a-z][a-z0-9_]{1,31}$')
);

CREATE INDEX IF NOT EXISTS observation_location_time
  ON byrdview.observation (location_id, observed_at DESC);

CREATE TABLE IF NOT EXISTS byrdview.follow_through (
  id uuid PRIMARY KEY,
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  situation_id uuid NOT NULL REFERENCES byrdview.situation (id),
  kind text NOT NULL CHECK (kind IN ('ACKNOWLEDGED', 'REFUND_REQUESTED', 'NOTE', 'AUTHORIZED', 'DECLINED')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
  actor text NOT NULL CHECK (actor IN ('OWNER', 'VIRTUAL_GM', 'CUSTOMER_SERVICE')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS follow_through_situation
  ON byrdview.follow_through (situation_id, created_at);

CREATE TABLE IF NOT EXISTS byrdview.simulated_seam (
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  seam text NOT NULL CHECK (seam IN ('DOOR', 'WDF_ENTRY', 'WDF_ZONE', 'WDF_RELEASE')),
  state text NOT NULL CHECK (state IN ('UNKNOWN', 'SIMULATED_ALLOW', 'SIMULATED_DENY')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (location_id, seam)
);

CREATE TABLE IF NOT EXISTS byrdview.integration_attempt (
  id uuid PRIMARY KEY,
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  source text NOT NULL CHECK (source IN (
    'camera', 'cards', 'door', 'machines', 'wdf', 'phone', 'text', 'payments'
  )),
  action text NOT NULL CHECK (char_length(action) BETWEEN 1 AND 80),
  result text NOT NULL CHECK (result IN (
    'UNKNOWN', 'REQUESTED', 'NOT_SENT', 'SIMULATED_ALLOW', 'SIMULATED_DENY'
  )),
  detail text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS integration_attempt_location
  ON byrdview.integration_attempt (location_id, source, created_at DESC);

CREATE TABLE IF NOT EXISTS byrdview.mock_vendor (
  id uuid PRIMARY KEY,
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  source text NOT NULL CHECK (source IN (
    'camera', 'cards', 'door', 'machines', 'wdf', 'phone', 'text', 'payments'
  )),
  action text NOT NULL CHECK (char_length(action) BETWEEN 1 AND 80),
  result text NOT NULL CHECK (result IN (
    'UNKNOWN', 'REQUESTED', 'NOT_SENT', 'SIMULATED_ALLOW', 'SIMULATED_DENY'
  )),
  lock_moved boolean NOT NULL DEFAULT false CHECK (lock_moved = false),
  money_sent boolean NOT NULL DEFAULT false CHECK (money_sent = false),
  detail text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mock_vendor_location
  ON byrdview.mock_vendor (location_id, source, created_at DESC);

CREATE TABLE IF NOT EXISTS byrdview.handling_pattern (
  id uuid PRIMARY KEY,
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  kind text NOT NULL,
  machine_key text NOT NULL,
  handling text NOT NULL CHECK (handling IN ('REFUND_REQUEST', 'SEEN')),
  taught_by text NOT NULL CHECK (taught_by IN ('OWNER', 'CUSTOMER_SERVICE')),
  times_taught integer NOT NULL DEFAULT 1 CHECK (times_taught >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (location_id, kind, machine_key, handling)
);

CREATE TABLE IF NOT EXISTS byrdview.visitor (
  id uuid PRIMARY KEY,
  phone text NOT NULL UNIQUE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT visitor_phone CHECK (phone ~ '^[0-9]{10,15}$')
);

CREATE TABLE IF NOT EXISTS byrdview.visitor_store (
  visitor_id uuid NOT NULL REFERENCES byrdview.visitor (id),
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  registered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visitor_id, location_id)
);

CREATE TABLE IF NOT EXISTS byrdview.door_recognition (
  id uuid PRIMARY KEY,
  visitor_id uuid NOT NULL REFERENCES byrdview.visitor (id),
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  result text NOT NULL CHECK (result = 'RECOGNIZED_ON_PHONE'),
  lock_moved boolean NOT NULL DEFAULT false CHECK (lock_moved = false),
  unlock_outcome text CHECK (
    unlock_outcome IS NULL
    OR unlock_outcome IN ('ACCEPTED', 'REFUSED', 'OFF', 'NOT_SENT')
  ),
  unlock_detail text CHECK (
    unlock_detail IS NULL OR char_length(unlock_detail) BETWEEN 1 AND 240
  ),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS byrdview.visitor_challenge (
  id uuid PRIMARY KEY,
  visitor_id uuid NOT NULL REFERENCES byrdview.visitor (id),
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  code text NOT NULL CHECK (code ~ '^[0-9]{6}$'),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS byrdview.staff_role (
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('ATTENDANT')),
  PRIMARY KEY (location_id, email)
);

CREATE TABLE IF NOT EXISTS byrdview.desk_grant (
  location_id uuid NOT NULL REFERENCES byrdview.location (id),
  principal_id uuid NOT NULL,
  desk text NOT NULL CHECK (desk IN ('OWNER', 'MANAGER', 'SERVICE')),
  PRIMARY KEY (location_id, principal_id, desk)
);
`;

const MACHINES: readonly { id: string; name: string; kind: MachineKind }[] = [
  { id: "washer-1", name: "Washer 1", kind: "WASHER" },
  { id: "washer-2", name: "Washer 2", kind: "WASHER" },
  { id: "washer-3", name: "Washer 3", kind: "WASHER" },
  { id: "dryer-1", name: "Dryer 1", kind: "DRYER" },
  { id: "dryer-2", name: "Dryer 2", kind: "DRYER" },
];

type LocationRow = {
  id: string;
  slug: string;
  name: string;
  city: string;
  code_hash: string;
  store_open: boolean;
  mark_unavailable_allowed: boolean;
  credit_limit_cents: number | null;
  timezone: string;
  open_minute: number | null;
  close_minute: number | null;
  hours_enabled: boolean;
  public_id: string | null;
  quiet_start_minute: number | null;
  quiet_end_minute: number | null;
  question_notes: unknown;
  opened_for_business?: boolean;
};

type ProblemRow = {
  id: string;
  code: string;
  source: EventSource;
  title: string;
  summary: string;
  customer_facing: boolean;
  self_action: "MARK_UNAVAILABLE" | null;
  safety: boolean;
  wait: ProblemDef["wait"];
  system: boolean;
  added_by: string | null;
  added_name: string | null;
  enabled: boolean | null;
  path: Choice["path"] | null;
  customized: boolean | null;
};

type SituationRow = {
  id: string;
  dedupe_key: string;
  source: EventSource;
  kind: string;
  subject: string;
  title: string;
  reason: string;
  steps: unknown;
  route: "SELF" | "MANAGER" | "OWNER";
  status: "OPEN" | "CLOSED";
  machine_id: string | null;
  machine_name: string | null;
  action: "MARK_UNAVAILABLE" | "NONE";
  resolution_note: string | null;
  customer_token: string | null;
  visitor_name?: string | null;
  visitor_phone_last4?: string | null;
  last_speaker?: string | null;
  vgm_state?: "PROPOSED" | "AGREED" | "DECLINED" | "WATCHING" | null;
  vgm_watch_until?: Date | null;
  priority?: string;
  config_revision?: number;
  packet_happened?: string | null;
  packet_impact?: string | null;
  packet_did?: string | null;
  packet_unknowns?: string | null;
  packet_options?: string | null;
  packet_deadline?: Date | null;
  packet_if_no?: string | null;
  packet_state?: string | null;
  work_state?: string | null;
  work_detail?: string | null;
  work_fallback?: string | null;
  work_verified?: Date | null;
  refund_request?: string | null;
  refund_approved?: boolean | null;
  refund_submitted?: boolean | null;
  work_assigned_to?: string | null;
  work_assigned_principal?: string | null;
  work_assigned_by?: string | null;
  work_deadline?: Date | null;
  work_accepted_at?: Date | null;
  work_accepted_by?: string | null;
  work_done_at?: Date | null;
  work_done_by?: string | null;
  work_done_note?: string | null;
  work_outcome?: string | null;
  work_evidence?: string | null;
  work_evidence_note?: string | null;
  vgm_agree?: string | null;
  journey_unit?: "ACCESS" | "HELP" | "REPORT" | "REMEDY" | "FOLLOW" | null;
  journey_report?: string | null;
  journey_remedy?: "NONE" | "PENDING" | null;
  journey_told?: string | null;
  journey_delivery?: "NOT_SENT" | null;
  journey_closure?: string | null;
  opened_at: Date;
  closed_at: Date | null;
};

type NoticeRow = {
  id: string;
  dedupe_key: string;
  source: EventSource;
  kind: string;
  subject: string;
  title: string;
  reason: string;
  steps: unknown;
  created_at: Date;
  promote_at: Date | null;
};

export type CameraIssue = Readonly<{
  id: string;
  kind: string;
  subject: string;
  eventCount: number;
  status: "OPEN" | "DEFERRED" | "ESCALATED";
  verification: "UNVERIFIED";
  mode: "SHADOW";
}>;

/**
 * A camera alert on its way to open work. A camera rule's alert is filed under
 * the problem made for that rule, and carries the name the card should show.
 */
export type DeliveredAlert =
  | CameraAlert
  | Readonly<{ source: "CAMERA"; kind: string; subject: string; label: string }>;

/** What a signed delivery said, with the names a lookup found. Kept for the Camera page. */
export type CameraEventDraft = CameraFacts &
  Readonly<{ ruleName: string | null; cameraName: string | null }>;

/** Put in front of the reason on open work that a camera delivery opened. Every camera delivery is a signed one. */
const REAL_CAMERA_LINE =
  "Reported by the Rhombus camera. Nobody has checked it.";

export type CameraIngressResult = Readonly<{
  duplicate: boolean;
  ignored: boolean;
  created: boolean;
  issues: readonly CameraIssue[];
}>;

type IssueRow = {
  id: string;
  kind: string;
  subject: string;
  event_count: number;
  status: CameraIssue["status"];
  verification: "UNVERIFIED";
  mode: "SHADOW";
};

const GATES = `
CREATE OR REPLACE FUNCTION byrdview.file_customer_report(
  p_situation_id uuid,
  p_location_id uuid,
  p_problem_id uuid,
  p_dedupe_key text,
  p_kind text,
  p_subject text,
  p_title text,
  p_reason text,
  p_steps jsonb,
  p_route text,
  p_machine_id text,
  p_machine_name text,
  p_token text,
  p_opened timestamptz,
  p_visitor_id uuid,
  p_unit text,
  p_customer_report text,
  p_remedy text,
  p_told_customer text,
  p_opening text,
  p_lookup_line text
) RETURNS void
LANGUAGE plpgsql
AS $file_customer_report$
BEGIN
  IF p_kind NOT IN ('WILL_NOT_START', 'CARD_NO_START', 'WET_FLOOR', 'ACCESS_HELP')
     OR p_route NOT IN ('OWNER', 'MANAGER')
     OR p_unit NOT IN ('ACCESS', 'REPORT', 'REMEDY')
     OR p_remedy NOT IN ('NONE', 'PENDING')
     OR (p_remedy = 'PENDING' AND p_kind <> 'CARD_NO_START')
     OR char_length(btrim(p_customer_report)) < 1
     OR char_length(btrim(p_opening)) < 1
  THEN
    RAISE EXCEPTION 'REFUSED' USING ERRCODE = '42501';
  END IF;
  INSERT INTO byrdview.situation
    (id, location_id, problem_id, dedupe_key, source, kind, subject, title, reason, steps,
     route, status, machine_id, machine_name, action, customer_token, opened_at, visitor_id)
  VALUES
    (p_situation_id, p_location_id, p_problem_id, p_dedupe_key, 'CUSTOM', p_kind, p_subject,
     p_title, p_reason, p_steps, p_route, 'OPEN', p_machine_id, p_machine_name, 'NONE',
     p_token, p_opened, p_visitor_id);
  INSERT INTO byrdview.conversation (situation_id, state, updated_at)
  VALUES (p_situation_id, 'AWAITING', p_opened);
  INSERT INTO byrdview.journey
    (situation_id, unit, customer_report, verified_fact, remedy, told_customer, delivery)
  VALUES
    (p_situation_id, p_unit, p_customer_report, NULL, p_remedy, p_told_customer, 'NOT_SENT');
  INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
  VALUES
    (gen_random_uuid(), p_situation_id, 'SYSTEM', p_opening, p_opened),
    (gen_random_uuid(), p_situation_id, 'CUSTOMER', p_customer_report, p_opened + interval '1 millisecond');
  IF char_length(btrim(p_lookup_line)) > 0 THEN
    INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
    VALUES (gen_random_uuid(), p_situation_id, 'CUSTOMER', p_lookup_line, p_opened + interval '2 milliseconds');
  END IF;
  INSERT INTO byrdview.audit (id, location_id, at, actor, action, detail)
  VALUES (
    gen_random_uuid(), p_location_id, now(), 'CUSTOMER', 'visit_report',
    jsonb_build_object(
      'situationId', p_situation_id,
      'visitorId', p_visitor_id,
      'kind', p_kind,
      'verified', false
    )
  );
END;
$file_customer_report$;

CREATE OR REPLACE FUNCTION byrdview.request_refund(
  p_id uuid,
  p_location_id uuid,
  p_situation_id uuid,
  p_body text,
  p_actor text,
  p_at timestamptz,
  p_customer_message text
) RETURNS TABLE (id uuid, duplicate boolean, body text, actor text, created_at timestamptz)
LANGUAGE plpgsql
AS $request_refund$
DECLARE
  existing record;
  current_kind text;
  current_status text;
BEGIN
  IF p_actor NOT IN ('CUSTOMER_SERVICE', 'OWNER')
     OR char_length(btrim(p_body)) < 1
  THEN
    RAISE EXCEPTION 'REFUSED' USING ERRCODE = '42501';
  END IF;
  SELECT s.kind, s.status INTO current_kind, current_status
    FROM byrdview.situation s
   WHERE s.id = p_situation_id AND s.location_id = p_location_id
   FOR UPDATE;
  IF current_kind IS NULL THEN
    RAISE EXCEPTION 'UNKNOWN_SITUATION' USING ERRCODE = 'P0002';
  END IF;
  IF current_kind <> 'CARD_NO_START' OR current_status <> 'OPEN' THEN
    RAISE EXCEPTION 'NOT_ELIGIBLE' USING ERRCODE = '42501';
  END IF;
  SELECT f.id, f.body, f.actor, f.created_at INTO existing
    FROM byrdview.follow_through f
   WHERE f.situation_id = p_situation_id AND f.kind = 'REFUND_REQUESTED'
   ORDER BY f.created_at
   LIMIT 1;
  IF existing.id IS NOT NULL THEN
    id := existing.id;
    duplicate := true;
    body := existing.body;
    actor := existing.actor;
    created_at := existing.created_at;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO byrdview.follow_through
    (id, location_id, situation_id, kind, body, actor, created_at)
  VALUES
    (p_id, p_location_id, p_situation_id, 'REFUND_REQUESTED', p_body, p_actor, p_at);
  UPDATE byrdview.journey
     SET unit = 'REMEDY', remedy = 'PENDING'
   WHERE situation_id = p_situation_id;
  INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
  VALUES (gen_random_uuid(), p_situation_id, p_actor, COALESCE(NULLIF(btrim(p_customer_message), ''), p_body), p_at);
  INSERT INTO byrdview.audit (id, location_id, at, actor, action, detail)
  VALUES (
    gen_random_uuid(), p_location_id, now(), p_actor, 'follow_through',
    jsonb_build_object(
      'situationId', p_situation_id,
      'kind', 'REFUND_REQUESTED',
      'verified', false,
      'refundPosted', false
    )
  );
  id := p_id;
  duplicate := false;
  body := p_body;
  actor := p_actor;
  created_at := p_at;
  RETURN NEXT;
END;
$request_refund$;

CREATE OR REPLACE FUNCTION byrdview.close_customer_report(
  p_location_id uuid,
  p_situation_id uuid,
  p_reason text,
  p_line text,
  p_at timestamptz
) RETURNS boolean
LANGUAGE plpgsql
AS $close_customer_report$
DECLARE
  current_status text;
  convo_state text;
BEGIN
  IF char_length(btrim(p_reason)) < 1 OR char_length(p_reason) > 200
     OR char_length(btrim(p_line)) < 1
  THEN
    RAISE EXCEPTION 'REFUSED' USING ERRCODE = '42501';
  END IF;
  SELECT status INTO current_status
    FROM byrdview.situation
   WHERE id = p_situation_id AND location_id = p_location_id
   FOR UPDATE;
  IF current_status IS NULL THEN
    RAISE EXCEPTION 'UNKNOWN_SITUATION' USING ERRCODE = 'P0002';
  END IF;
  IF current_status = 'CLOSED' THEN
    RETURN false;
  END IF;
  UPDATE byrdview.situation
     SET status = 'CLOSED',
         closed_at = p_at,
         closed_by = 'OWNER',
         resolution_note = p_reason
   WHERE id = p_situation_id;
  UPDATE byrdview.journey
     SET closure = p_reason
   WHERE situation_id = p_situation_id;
  SELECT state INTO convo_state
    FROM byrdview.conversation
   WHERE situation_id = p_situation_id
   FOR UPDATE;
  IF convo_state IN ('AWAITING', 'CLARIFY') THEN
    UPDATE byrdview.conversation
       SET state = 'CLOSED', updated_at = p_at
     WHERE situation_id = p_situation_id;
    INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
    VALUES (gen_random_uuid(), p_situation_id, 'OWNER', p_line, p_at);
  END IF;
  INSERT INTO byrdview.audit (id, location_id, at, actor, action, detail)
  VALUES (
    gen_random_uuid(), p_location_id, now(), 'OWNER', 'situation_closed',
    jsonb_build_object('situationId', p_situation_id, 'verified', false)
  );
  RETURN true;
END;
$close_customer_report$;

CREATE OR REPLACE FUNCTION byrdview.record_provider_result(
  p_location_id uuid,
  p_source text,
  p_action text,
  p_result text,
  p_detail text
) RETURNS void
LANGUAGE plpgsql
AS $record_provider_result$
BEGIN
  IF p_source NOT IN ('camera', 'cards', 'door', 'machines', 'wdf', 'phone', 'text', 'payments')
     OR p_result NOT IN ('UNKNOWN', 'REQUESTED', 'NOT_SENT', 'SIMULATED_ALLOW', 'SIMULATED_DENY')
     OR char_length(btrim(p_action)) < 1
     OR char_length(btrim(p_action)) > 80
     OR char_length(btrim(p_detail)) < 1
  THEN
    RAISE EXCEPTION 'REFUSED' USING ERRCODE = '42501';
  END IF;
  INSERT INTO byrdview.integration_attempt
    (id, location_id, source, action, result, detail)
  VALUES
    (gen_random_uuid(), p_location_id, p_source, btrim(p_action), p_result, p_detail);
  INSERT INTO byrdview.mock_vendor
    (id, location_id, source, action, result, lock_moved, money_sent, detail)
  VALUES
    (gen_random_uuid(), p_location_id, p_source, btrim(p_action), p_result, false, false, p_detail);
END;
$record_provider_result$;

CREATE OR REPLACE FUNCTION byrdview.set_store_business(
  p_location_id uuid,
  p_open boolean
) RETURNS boolean
LANGUAGE plpgsql
AS $set_store_business$
BEGIN
  IF p_open IS NULL THEN
    RAISE EXCEPTION 'REFUSED' USING ERRCODE = '42501';
  END IF;
  UPDATE byrdview.location
     SET opened_for_business = p_open
   WHERE id = p_location_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'UNKNOWN_STORE' USING ERRCODE = 'P0002';
  END IF;
  INSERT INTO byrdview.audit (id, location_id, at, actor, action, detail)
  VALUES (
    gen_random_uuid(), p_location_id, now(), 'OWNER', 'store_business',
    jsonb_build_object(
      'open', p_open,
      'verified', false,
      'providers', 'mock'
    )
  );
  RETURN p_open;
END;
$set_store_business$;
`;

const LOCATION_COLUMNS =
  "id, slug, name, city, code_hash, store_open, mark_unavailable_allowed, credit_limit_cents, timezone, open_minute, close_minute, hours_enabled, public_id, quiet_start_minute, quiet_end_minute, question_notes, opened_for_business";

async function ensureColumns(client: PoolClient) {
  await client.query(`
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS street_address text;
    ALTER TABLE byrdview.visitor ADD COLUMN IF NOT EXISTS email text;
    ALTER TABLE byrdview.door_recognition
      ADD COLUMN IF NOT EXISTS unlock_outcome text;
    ALTER TABLE byrdview.door_recognition
      ADD COLUMN IF NOT EXISTS unlock_detail text;
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS opened_for_business boolean NOT NULL DEFAULT false;
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS decisions jsonb NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'America/Chicago';
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS open_minute smallint;
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS close_minute smallint;
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS hours_enabled boolean NOT NULL DEFAULT false;
    ALTER TABLE byrdview.notice ADD COLUMN IF NOT EXISTS promote_at timestamptz;
    ALTER TABLE byrdview.provider_delivery ADD COLUMN IF NOT EXISTS lineage_id uuid;
    ALTER TABLE byrdview.message DROP CONSTRAINT IF EXISTS message_speaker_check;
    ALTER TABLE byrdview.message ADD CONSTRAINT message_speaker_check
      CHECK (speaker IN ('MANAGER', 'CUSTOMER', 'CUSTOMER_SERVICE', 'OWNER', 'SYSTEM'));
    ALTER TABLE byrdview.situation ADD COLUMN IF NOT EXISTS visitor_id uuid;
    ALTER TABLE byrdview.follow_through DROP CONSTRAINT IF EXISTS follow_through_kind_check;
    ALTER TABLE byrdview.follow_through ADD CONSTRAINT follow_through_kind_check
      CHECK (kind IN ('ACKNOWLEDGED', 'REFUND_REQUESTED', 'NOTE', 'AUTHORIZED', 'DECLINED'));
    ALTER TABLE byrdview.service_question DROP CONSTRAINT IF EXISTS service_question_state_check;
    ALTER TABLE byrdview.service_question ADD CONSTRAINT service_question_state_check
      CHECK (state IN ('PENDING', 'PORT_ABSENT', 'UNKNOWN'));
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS public_id text;
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS quiet_start_minute smallint;
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS quiet_end_minute smallint;
    ALTER TABLE byrdview.location
      ADD COLUMN IF NOT EXISTS simulation_ack boolean NOT NULL DEFAULT false;
    ALTER TABLE byrdview.location
      ADD COLUMN IF NOT EXISTS question_notes jsonb NOT NULL DEFAULT '{}'::jsonb;
    CREATE INDEX IF NOT EXISTS situation_location_status
      ON byrdview.situation (location_id, status, opened_at DESC);
    CREATE TABLE IF NOT EXISTS byrdview.desk_grant (
      location_id uuid NOT NULL REFERENCES byrdview.location (id),
      principal_id uuid NOT NULL,
      desk text NOT NULL CHECK (desk IN ('OWNER', 'MANAGER', 'SERVICE')),
      PRIMARY KEY (location_id, principal_id, desk)
    );
    CREATE TABLE IF NOT EXISTS byrdview.camera_ingress (
      connection_id text PRIMARY KEY CHECK (connection_id ~ '^[a-f0-9]{32}$'),
      location_id uuid NOT NULL UNIQUE REFERENCES byrdview.location (id),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS byrdview.camera_inbox (
      id uuid PRIMARY KEY,
      connection_id text NOT NULL,
      location_id uuid NOT NULL REFERENCES byrdview.location (id),
      received_at timestamptz NOT NULL DEFAULT now(),
      verify_result text NOT NULL CHECK (verify_result IN ('sha256', 'sha1', 'shared')),
      raw_body text NOT NULL,
      delivery_digest bytea NOT NULL,
      outcome text NOT NULL CHECK (outcome IN ('CAPTURED', 'ISSUE', 'IGNORED', 'DUPLICATE')),
      UNIQUE (connection_id, delivery_digest)
    );
    CREATE TABLE IF NOT EXISTS byrdview.camera_rule (
      location_id uuid NOT NULL REFERENCES byrdview.location (id),
      rule_uuid text NOT NULL CHECK (rule_uuid ~ '^[A-Za-z0-9_-]{22}$'),
      problem_code text NOT NULL,
      name text CHECK (name IS NULL OR char_length(name) BETWEEN 1 AND 120),
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (location_id, rule_uuid)
    );
    CREATE TABLE IF NOT EXISTS byrdview.camera_event (
      id uuid PRIMARY KEY,
      inbox_id uuid NOT NULL UNIQUE REFERENCES byrdview.camera_inbox (id),
      location_id uuid NOT NULL REFERENCES byrdview.location (id),
      shape text NOT NULL CHECK (shape IN ('RULE', 'ORGANIZATION')),
      rule_uuid text,
      event_uuid text,
      device_uuid text,
      rule_name text,
      camera_name text,
      activities text NOT NULL DEFAULT '',
      summary text,
      occurred_at timestamptz,
      outcome text NOT NULL CHECK (outcome IN ('CAPTURED', 'ISSUE', 'IGNORED')),
      detail text CHECK (detail IS NULL OR char_length(detail) BETWEEN 1 AND 700),
      received_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS camera_event_location_recent
      ON byrdview.camera_event (location_id, received_at DESC);
    -- "The floor camera" was the simulated camera. A store that was seeded
    -- before the camera became real keeps the old name until this runs.
    UPDATE byrdview.problem
       SET title = 'Person on camera'
     WHERE code = 'PERSON_PRESENT' AND system = true
       AND title = 'Person on the floor camera'
       AND NOT EXISTS
         (SELECT 1 FROM byrdview.problem other WHERE lower(other.title) = 'person on camera');
    CREATE TABLE IF NOT EXISTS byrdview.machine_signal (
      id uuid PRIMARY KEY,
      location_id uuid NOT NULL REFERENCES byrdview.location (id),
      machine_id text NOT NULL,
      machine_name text NOT NULL,
      kind text NOT NULL CHECK (kind IN ('DOWN', 'UP', 'FAULT')),
      source text NOT NULL CHECK (source IN ('CUSTOMER', 'OWNER', 'MACHINE_HOOK')),
      detail text NOT NULL CHECK (char_length(detail) BETWEEN 1 AND 240),
      observed_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS machine_signal_machine
      ON byrdview.machine_signal (location_id, machine_id, observed_at DESC);
    ALTER TABLE byrdview.machine_signal DROP CONSTRAINT IF EXISTS machine_signal_source_check;
    ALTER TABLE byrdview.machine_signal ADD CONSTRAINT machine_signal_source_check
      CHECK (source IN ('CUSTOMER', 'OWNER', 'MACHINE_HOOK', 'SIMULATED'));
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS mock_world boolean NOT NULL DEFAULT false;
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS mock_seed integer;
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS mock_started_at timestamptz;
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS mock_cursor timestamptz;
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS mock_skew_minutes integer NOT NULL DEFAULT 0;
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS vgm_reviewed_at timestamptz;
    CREATE TABLE IF NOT EXISTS byrdview.outbox_message (
      id uuid PRIMARY KEY,
      location_id uuid NOT NULL REFERENCES byrdview.location (id),
      channel text NOT NULL CHECK (channel IN ('TEXT', 'EMAIL')),
      audience text NOT NULL CHECK (audience IN ('CUSTOMER', 'OWNER', 'STAFF')),
      to_label text NOT NULL,
      kind text NOT NULL,
      body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 600),
      secret text,
      delivery text NOT NULL DEFAULT 'NOT_SENT' CHECK (delivery = 'NOT_SENT'),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS outbox_message_place
      ON byrdview.outbox_message (location_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS byrdview.vgm_decision (
      id uuid PRIMARY KEY,
      location_id uuid NOT NULL REFERENCES byrdview.location (id),
      situation_id uuid NOT NULL UNIQUE REFERENCES byrdview.situation (id),
      scenario text NOT NULL,
      state text NOT NULL CHECK (state IN ('PROPOSED', 'AGREED', 'DECLINED', 'WATCHING')),
      agree_label text NOT NULL,
      agreed_line text NOT NULL,
      declined_line text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      decided_at timestamptz,
      watch_until timestamptz
    );
    INSERT INTO byrdview.problem
      (id, code, source, title, summary, customer_facing, self_action, safety, wait, system, added_by)
    VALUES (
      'b1111111-0000-4000-8000-000000000001',
      'VGM_WATCH',
      'CUSTOM',
      'Virtual GM',
      'The Virtual GM noticed a pattern in this store.',
      false,
      NULL,
      false,
      'NONE',
      true,
      NULL
    )
    ON CONFLICT (code) DO NOTHING;
  `);
  await client.query(`
    UPDATE byrdview.location
       SET public_id = substr(md5(id::text || random()::text), 1, 16)
     WHERE public_id IS NULL
  `);
  await client.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS location_public_id
      ON byrdview.location (public_id)
  `);
  await client.query(`
    UPDATE byrdview.location
       SET credit_limit_cents = 1000
     WHERE credit_limit_cents > 1000
  `);
  await client.query(GAP_SQL);
  await client.query(`
    ALTER TABLE byrdview.work_order ADD COLUMN IF NOT EXISTS assigned_to text;
    ALTER TABLE byrdview.work_order ADD COLUMN IF NOT EXISTS assigned_principal uuid;
    ALTER TABLE byrdview.work_order ADD COLUMN IF NOT EXISTS assigned_by text;
    ALTER TABLE byrdview.work_order ADD COLUMN IF NOT EXISTS accepted_by text;
    ALTER TABLE byrdview.work_order ADD COLUMN IF NOT EXISTS done_at timestamptz;
    ALTER TABLE byrdview.work_order ADD COLUMN IF NOT EXISTS done_by text;
    ALTER TABLE byrdview.work_order ADD COLUMN IF NOT EXISTS done_note text;
    ALTER TABLE byrdview.work_order ADD COLUMN IF NOT EXISTS outcome text;
    ALTER TABLE byrdview.work_order ADD COLUMN IF NOT EXISTS evidence_state text NOT NULL DEFAULT 'NONE';
    ALTER TABLE byrdview.work_order ADD COLUMN IF NOT EXISTS evidence_note text;
    ALTER TABLE byrdview.work_order ADD COLUMN IF NOT EXISTS evidence_at timestamptz;
    ALTER TABLE byrdview.work_order ADD COLUMN IF NOT EXISTS escalated_at timestamptz;
    ALTER TABLE byrdview.work_order DROP CONSTRAINT IF EXISTS work_order_outcome_check;
    ALTER TABLE byrdview.work_order ADD CONSTRAINT work_order_outcome_check
      CHECK (outcome IS NULL OR outcome IN ('DONE_CLAIMED', 'COULD_NOT_FIX'));
    ALTER TABLE byrdview.work_order DROP CONSTRAINT IF EXISTS work_order_evidence_check;
    ALTER TABLE byrdview.work_order ADD CONSTRAINT work_order_evidence_check
      CHECK (evidence_state IN ('NONE', 'WAITING', 'PASSED', 'FAILED'));
    ALTER TABLE byrdview.situation DROP CONSTRAINT IF EXISTS situation_closed_by_check;
    ALTER TABLE byrdview.situation ADD CONSTRAINT situation_closed_by_check
      CHECK (closed_by IN ('OWNER', 'MANAGER', 'VIRTUAL_GM'));
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS mock_repaired_at timestamptz;
    CREATE TABLE IF NOT EXISTS byrdview.daily_brief (
      id uuid PRIMARY KEY,
      location_id uuid NOT NULL REFERENCES byrdview.location (id),
      brief_day date NOT NULL,
      body jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (location_id, brief_day)
    );
    ALTER TABLE byrdview.machine ADD COLUMN IF NOT EXISTS retired_at timestamptz;
    ALTER TABLE byrdview.machine ADD COLUMN IF NOT EXISTS retired_reason text;
    ALTER TABLE byrdview.machine ADD COLUMN IF NOT EXISTS added_at timestamptz;
    ALTER TABLE byrdview.location ADD COLUMN IF NOT EXISTS mock_weak_machine text;
    CREATE INDEX IF NOT EXISTS audit_location_at_idx
      ON byrdview.audit (location_id, at DESC);
  `);
  await client.query(`
    ALTER TABLE byrdview.vgm_decision ADD COLUMN IF NOT EXISTS watch_until timestamptz;
    DO $$
    DECLARE constraint_name text;
    BEGIN
      FOR constraint_name IN
        SELECT con.conname
          FROM pg_constraint con
         WHERE con.conrelid = 'byrdview.vgm_decision'::regclass
           AND con.contype = 'c'
           AND pg_get_constraintdef(con.oid) LIKE '%state%'
      LOOP
        EXECUTE format(
          'ALTER TABLE byrdview.vgm_decision DROP CONSTRAINT %I',
          constraint_name
        );
      END LOOP;
    END $$;
    ALTER TABLE byrdview.vgm_decision ADD CONSTRAINT vgm_decision_state_check
      CHECK (state IN ('PROPOSED', 'AGREED', 'DECLINED', 'WATCHING'));
  `);
  await client.query(`
    ALTER TABLE byrdview.location DROP CONSTRAINT IF EXISTS credit_limit_range;
    ALTER TABLE byrdview.location ADD CONSTRAINT credit_limit_range CHECK (
      credit_limit_cents IS NULL
      OR (credit_limit_cents >= 0 AND credit_limit_cents <= 1000)
    );
  `);
  await client.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'situation_visitor_fk'
      ) THEN
        ALTER TABLE byrdview.situation
          ADD CONSTRAINT situation_visitor_fk
          FOREIGN KEY (visitor_id) REFERENCES byrdview.visitor (id);
      END IF;
    END $$;
  `);
  await client.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'location_hours_range'
      ) THEN
        ALTER TABLE byrdview.location ADD CONSTRAINT location_hours_range CHECK (
          (open_minute IS NULL AND close_minute IS NULL)
          OR (
            open_minute BETWEEN 0 AND 1439
            AND close_minute BETWEEN 0 AND 1439
            AND open_minute <> close_minute
          )
        );
      END IF;
    END $$;
  `);
}

async function recordMachineSignal(
  client: PoolClient,
  input: {
    locationId: string;
    machineId: string;
    kind: MachineSignalKind;
    source: "CUSTOMER" | "OWNER" | "MACHINE_HOOK" | "SIMULATED";
    detail: string;
    at?: Date;
  },
) {
  const machine = await client.query<{ name: string }>(
    `SELECT name FROM byrdview.machine
      WHERE location_id = $1 AND id = $2 AND retired_at IS NULL`,
    [input.locationId, input.machineId],
  );
  const name = machine.rows[0]?.name;
  if (!name) throw new StoreError("UNKNOWN_MACHINE");
  const detail = input.detail.replace(/\s+/g, " ").trim();
  if (detail.length < 1 || detail.length > 240)
    throw new StoreError("BAD_SETTINGS");
  await client.query(
    `INSERT INTO byrdview.machine_signal
      (id, location_id, machine_id, machine_name, kind, source, detail, observed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8, now()))`,
    [
      randomUUID(),
      input.locationId,
      input.machineId,
      name,
      input.kind,
      input.source,
      detail,
      input.at ?? null,
    ],
  );
}

/** A text or email that would have gone out. Nothing here is ever sent. */
async function queueOutbox(
  client: Pool | PoolClient,
  row: {
    locationId: string;
    channel: "TEXT" | "EMAIL";
    audience: "CUSTOMER" | "OWNER" | "STAFF";
    to: string;
    kind: string;
    body: string;
    secret?: string | null;
  },
) {
  await client.query(
    `INSERT INTO byrdview.outbox_message
      (id, location_id, channel, audience, to_label, kind, body, secret)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      randomUUID(),
      row.locationId,
      row.channel,
      row.audience,
      row.to.slice(0, 120),
      row.kind,
      row.body.replace(/\s+/g, " ").trim().slice(0, 600),
      row.secret ?? null,
    ],
  );
}

function clip(text: string, max = 500) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

/** A line on the report's follow-through. It never verifies an outcome. */
async function followNote(
  client: PoolClient,
  locationId: string,
  situationId: string,
  actor: "OWNER" | "VIRTUAL_GM",
  body: string,
) {
  await client.query(
    `INSERT INTO byrdview.follow_through
      (id, location_id, situation_id, kind, body, actor, created_at)
     VALUES ($1,$2,$3,'NOTE',$4,$5,now())`,
    [randomUUID(), locationId, situationId, clip(body), actor],
  );
}

type WorkPerson = { principalId: string; accountKind: "OPERATOR" | "STAFF" };

/** How a signed-in person is named on an assignment. */
async function personLabel(
  client: PoolClient,
  locationId: string,
  who: WorkPerson,
) {
  if (who.accountKind === "OPERATOR") return "the owner";
  const row = await client.query<{ email: string }>(
    `SELECT email FROM byrdview.staff_role
      WHERE location_id = $1 AND principal_id = $2`,
    [locationId, who.principalId],
  );
  return row.rows[0]?.email ?? "a person at this store";
}

/**
 * Assign the work on a report to a person on this desk. `to` is an email,
 * "OWNER", or left out to follow the store's Decisions. Nobody is sent.
 */
async function assignInTransaction(
  client: PoolClient,
  locationId: string,
  situationId: string,
  by: "OWNER" | "VIRTUAL_GM",
  to?: string,
) {
  const found = await client.query<{
    title: string;
    priority: string | null;
    status: string;
  }>(
    `SELECT title, priority, status FROM byrdview.situation
      WHERE id = $1 AND location_id = $2
      FOR UPDATE`,
    [situationId, locationId],
  );
  const current = found.rows[0];
  if (!current || current.status !== "OPEN")
    throw new StoreError("UNKNOWN_SITUATION");
  const saved = decisionsFrom(
    (
      await client.query<{ decisions: unknown }>(
        `SELECT decisions FROM byrdview.location WHERE id = $1`,
        [locationId],
      )
    ).rows[0]?.decisions,
  );
  const wanted =
    to === undefined
      ? saved.workGoesTo
      : to === "OWNER"
        ? ""
        : to.trim().toLowerCase();
  let label = "the owner";
  let principal: string | null = null;
  if (wanted) {
    const person = await client.query<{ email: string; principal_id: string }>(
      `SELECT s.email, s.principal_id::text AS principal_id
         FROM byrdview.staff_role s
        WHERE s.location_id = $1
          AND s.email = $2
          AND s.principal_id IS NOT NULL
          AND (
            NOT EXISTS (
              SELECT 1 FROM byrdview.desk_grant g
               WHERE g.location_id = s.location_id AND g.principal_id = s.principal_id
            )
            OR EXISTS (
              SELECT 1 FROM byrdview.desk_grant g
               WHERE g.location_id = s.location_id
                 AND g.principal_id = s.principal_id
                 AND g.desk IN ('OWNER', 'MANAGER')
            )
          )`,
      [locationId, wanted],
    );
    const match = person.rows[0];
    if (match) {
      label = match.email;
      principal = match.principal_id;
    } else if (to !== undefined) {
      // A named person who is not on this store's desks cannot be assigned.
      throw new StoreError("BAD_ACCOUNT");
    }
  }
  const minutes = acceptMinutes(current.priority ?? "P3", saved);
  const detail = `Assigned to ${label} on this desk. Nobody was sent and no vendor was contacted.`;
  await client.query(
    `INSERT INTO byrdview.work_order
      (situation_id, location_id, state, detail, deadline,
       assigned_to, assigned_principal, assigned_by)
     VALUES ($1, $2, 'UNKNOWN', $3, now() + make_interval(mins => $4), $5, $6, $7)
     ON CONFLICT (situation_id) DO UPDATE
       SET detail = EXCLUDED.detail,
           deadline = EXCLUDED.deadline,
           assigned_to = EXCLUDED.assigned_to,
           assigned_principal = EXCLUDED.assigned_principal,
           assigned_by = EXCLUDED.assigned_by,
           accepted_at = NULL,
           accepted_by = NULL,
           fallback_note = NULL,
           done_at = NULL,
           done_by = NULL,
           done_note = NULL,
           outcome = NULL,
           evidence_state = 'NONE',
           evidence_note = NULL,
           evidence_at = NULL,
           escalated_at = NULL,
           created_at = now()`,
    [situationId, locationId, detail, minutes, label, principal, by],
  );
  await followNote(
    client,
    locationId,
    situationId,
    by,
    `${by === "VIRTUAL_GM" ? "The Virtual GM" : "The owner"} assigned this to ${label}. Accept within ${minutes} minutes or it comes back to the owner. Nobody was sent.`,
  );
  await queueOutbox(client, {
    locationId,
    channel: "TEXT",
    audience: principal ? "STAFF" : "OWNER",
    to: label === "the owner" ? "The owner" : label,
    kind: "ASSIGNMENT",
    body: `New work: ${current.title}. Accept it on the desk within ${minutes} minutes. This text was not sent.`,
  });
  await audit(client, locationId, by, "work_assigned", {
    situationId,
    to: principal ? "STAFF" : "OWNER",
    minutes,
    sent: false,
  });
  return { assignedTo: label, minutes };
}

/**
 * Unfinished work assigned to a person who can no longer take it goes back to
 * the owner, with the reason on the report. Work already marked done keeps
 * waiting for its evidence.
 */
async function returnWork(
  client: PoolClient,
  locationId: string,
  principalId: string,
  why: string,
) {
  const rows = await client.query<{ situation_id: string }>(
    `SELECT w.situation_id
       FROM byrdview.work_order w
       JOIN byrdview.situation s ON s.id = w.situation_id
      WHERE w.location_id = $1
        AND w.assigned_principal = $2
        AND s.status = 'OPEN'
        AND w.outcome IS DISTINCT FROM 'DONE_CLAIMED'`,
    [locationId, principalId],
  );
  for (const row of rows.rows) {
    await followNote(client, locationId, row.situation_id, "OWNER", why);
    await assignInTransaction(
      client,
      locationId,
      row.situation_id,
      "OWNER",
      "OWNER",
    );
  }
  return rows.rows.length;
}

/** An unaccepted assignment past its time goes back to the owner. */
async function stampOverdue(client: PoolClient, locationId: string) {
  const rows = await client.query<{
    situation_id: string;
    assigned_to: string | null;
    title: string;
  }>(
    `UPDATE byrdview.work_order w
        SET fallback_note = CASE
              WHEN w.assigned_to IS NULL
                THEN 'Nobody accepted this assignment. Fallback is recorded. Nobody was sent.'
              ELSE 'Nobody accepted this assignment in time. It is back with the owner. Nobody was sent.'
            END,
            escalated_at = now()
       FROM byrdview.situation s
      WHERE s.id = w.situation_id
        AND w.location_id = $1
        AND w.accepted_at IS NULL
        AND w.deadline < now()
        AND w.fallback_note IS NULL
      RETURNING w.situation_id, w.assigned_to, s.title`,
    [locationId],
  );
  for (const row of rows.rows) {
    if (!row.assigned_to) continue;
    await followNote(
      client,
      locationId,
      row.situation_id,
      "VIRTUAL_GM",
      `${row.assigned_to === "the owner" ? "The owner" : row.assigned_to} did not accept in the time set on Decisions. This is back with the owner. Nobody was sent.`,
    );
    await queueOutbox(client, {
      locationId,
      channel: "TEXT",
      audience: "OWNER",
      to: "The owner",
      kind: "OWNER_NOTICE",
      body: `Nobody accepted: ${row.title}. It is back with you. This text was not sent.`,
    });
  }
  return rows.rows.length;
}

/**
 * Judge the evidence on work that was marked done. A pass closes the report
 * only when the owner let the Virtual GM act. Returns how many changed.
 */
async function checkEvidence(client: PoolClient, locationId: string) {
  const waiting = await client.query<{
    situation_id: string;
    done_at: Date;
    machine_id: string;
    title: string;
    evidence_note: string | null;
  }>(
    `SELECT w.situation_id, w.done_at, s.machine_id, s.title, w.evidence_note
       FROM byrdview.work_order w
       JOIN byrdview.situation s ON s.id = w.situation_id
      WHERE w.location_id = $1
        AND s.status = 'OPEN'
        AND w.outcome = 'DONE_CLAIMED'
        AND w.evidence_state = 'WAITING'
        AND w.done_at IS NOT NULL
        AND s.machine_id IS NOT NULL
      FOR UPDATE OF w`,
    [locationId],
  );
  if (waiting.rows.length === 0) return 0;
  const mayAct = decisionsFrom(
    (
      await client.query<{ decisions: unknown }>(
        `SELECT decisions FROM byrdview.location WHERE id = $1`,
        [locationId],
      )
    ).rows[0]?.decisions,
  ).vgmMayAct;
  let changed = 0;
  for (const row of waiting.rows) {
    const signals = await client.query<{
      kind: "UP" | "DOWN" | "FAULT";
      source: string;
      observed_at: Date;
    }>(
      `SELECT kind, source, observed_at FROM byrdview.machine_signal
        WHERE location_id = $1 AND machine_id = $2 AND observed_at > $3`,
      [locationId, row.machine_id, row.done_at],
    );
    const verdict = judgeEvidence({
      doneAt: row.done_at.getTime(),
      signals: signals.rows.map((signal) => ({
        kind: signal.kind,
        source: signal.source,
        at: signal.observed_at.getTime(),
      })),
    });
    if (verdict.state === "WAITING") {
      if (verdict.note !== row.evidence_note) {
        await client.query(
          `UPDATE byrdview.work_order
              SET evidence_note = $2, evidence_at = now()
            WHERE situation_id = $1`,
          [row.situation_id, verdict.note],
        );
        changed += 1;
      }
      continue;
    }
    changed += 1;
    await client.query(
      `UPDATE byrdview.work_order
          SET evidence_state = $2, evidence_note = $3, evidence_at = now(),
              escalated_at = CASE WHEN $2 = 'FAILED' THEN now() ELSE escalated_at END
        WHERE situation_id = $1`,
      [row.situation_id, verdict.state, verdict.note],
    );
    if (verdict.state === "FAILED") {
      await followNote(client, locationId, row.situation_id, "VIRTUAL_GM", verdict.note);
      await queueOutbox(client, {
        locationId,
        channel: "TEXT",
        audience: "OWNER",
        to: "The owner",
        kind: "OWNER_NOTICE",
        body: `It failed again after the work was marked done: ${row.title}. This text was not sent.`,
      });
      await audit(client, locationId, "VIRTUAL_GM", "evidence_failed", {
        situationId: row.situation_id,
        verified: false,
      });
      continue;
    }
    if (!mayAct) {
      await followNote(
        client,
        locationId,
        row.situation_id,
        "VIRTUAL_GM",
        `${verdict.note} The report stays open. Closing it is the owner's decision.`,
      );
      await audit(client, locationId, "VIRTUAL_GM", "evidence_passed", {
        situationId: row.situation_id,
        simulated: verdict.simulated,
        closed: false,
      });
      continue;
    }
    const line = `Closed by the Virtual GM under the owner's permission. ${verdict.note}`;
    await followNote(client, locationId, row.situation_id, "VIRTUAL_GM", line);
    await client.query(
      `UPDATE byrdview.situation
          SET status = 'CLOSED', closed_at = now(), closed_by = 'VIRTUAL_GM',
              resolution_note = $2
        WHERE id = $1 AND status = 'OPEN'`,
      [row.situation_id, clip(line)],
    );
    await closeOpenConversation(client, row.situation_id, new Date(), line);
    await audit(client, locationId, "VIRTUAL_GM", "evidence_passed", {
      situationId: row.situation_id,
      simulated: verdict.simulated,
      closed: true,
    });
  }
  return changed;
}

/** Facts for the daily brief, read from what is on record right now. */
async function gatherBrief(
  client: PoolClient,
  locationId: string,
): Promise<BriefFacts> {
  const place = await client.query<{ day: string; mock_world: boolean }>(
    `SELECT to_char(now() AT TIME ZONE timezone, 'YYYY-MM-DD') AS day, mock_world
       FROM byrdview.location WHERE id = $1`,
    [locationId],
  );
  const open = await client.query<{
    title: string;
    kind: string;
    route: string;
    priority: string | null;
    vgm_state: string | null;
    assigned_to: string | null;
    assigned_by: string | null;
    accepted_at: Date | null;
    accepted_by: string | null;
    deadline: Date | null;
    done_at: Date | null;
    outcome: string | null;
    evidence_state: string | null;
    assigned_recently: boolean | null;
  }>(
    `SELECT s.title, s.kind, s.route, s.priority, d.state AS vgm_state,
            w.assigned_to, w.assigned_by, w.accepted_at, w.accepted_by,
            w.deadline, w.done_at, w.outcome, w.evidence_state,
            w.created_at > now() - interval '1 day' AS assigned_recently
       FROM byrdview.situation s
       LEFT JOIN byrdview.vgm_decision d ON d.situation_id = s.id
       LEFT JOIN byrdview.work_order w ON w.situation_id = s.id
      WHERE s.location_id = $1 AND s.status = 'OPEN'
      ORDER BY s.priority ASC, s.opened_at DESC`,
    [locationId],
  );
  const acted = await client.query<{ title: string }>(
    `SELECT DISTINCT s.title
       FROM byrdview.follow_through f
       JOIN byrdview.situation s ON s.id = f.situation_id
      WHERE f.location_id = $1
        AND f.actor = 'VIRTUAL_GM'
        AND f.kind = 'AUTHORIZED'
        AND f.created_at > now() - interval '1 day'`,
    [locationId],
  );
  const closed = await client.query<{ title: string }>(
    `SELECT title FROM byrdview.situation
      WHERE location_id = $1
        AND closed_by = 'VIRTUAL_GM'
        AND closed_at > now() - interval '1 day'`,
    [locationId],
  );
  const counts = await client.query<{
    answered: number;
    new_reports: number;
    set_aside: number;
    not_sent: number;
  }>(
    `SELECT
       (SELECT count(*)::int FROM byrdview.audit
         WHERE location_id = $1 AND action = 'vgm_answered'
           AND at > now() - interval '1 day') AS answered,
       (SELECT count(*)::int FROM byrdview.situation
         WHERE location_id = $1 AND kind <> 'VGM_WATCH'
           AND opened_at > now() - interval '1 day') AS new_reports,
       (SELECT count(*)::int FROM byrdview.notice
         WHERE location_id = $1) AS set_aside,
       (SELECT count(*)::int FROM byrdview.outbox_message
         WHERE location_id = $1
           AND created_at > now() - interval '1 day') AS not_sent`,
    [locationId],
  );
  const machines = await client.query<{
    name: string;
    status: string;
    latest_kind: string | null;
    latest_at: Date | null;
    has_open: boolean;
  }>(
    `SELECT m.name, m.status, latest.kind AS latest_kind, latest.observed_at AS latest_at,
            EXISTS (
              SELECT 1 FROM byrdview.situation s
               WHERE s.location_id = m.location_id
                 AND s.machine_id = m.id AND s.status = 'OPEN'
            ) AS has_open
       FROM byrdview.machine m
       LEFT JOIN LATERAL (
         SELECT g.kind, g.observed_at FROM byrdview.machine_signal g
          WHERE g.location_id = m.location_id AND g.machine_id = m.id
          ORDER BY g.observed_at DESC LIMIT 1
       ) latest ON true
      WHERE m.location_id = $1 AND m.retired_at IS NULL
      ORDER BY m.id`,
    [locationId],
  );
  const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
  const rows = open.rows;
  const work = rows.filter((row) => row.assigned_to);
  return {
    day: place.rows[0]?.day ?? new Date().toISOString().slice(0, 10),
    proposals: rows
      .filter((row) => row.kind === "VGM_WATCH" && row.vgm_state === "PROPOSED")
      .map((row) => row.title),
    urgent: rows
      // Everything the Now page counts as waiting on the owner, so the brief
      // and the page never disagree about what is open.
      .filter((row) => row.kind !== "VGM_WATCH" && row.route === "OWNER")
      .map((row) => ({ title: row.title, priority: row.priority ?? "" })),
    unaccepted: work
      .filter(
        (row) =>
          !row.accepted_at &&
          row.deadline !== null &&
          row.deadline.getTime() < Date.now(),
      )
      .map((row) => ({ title: row.title, assignedTo: row.assigned_to ?? "" })),
    couldNotFix: work
      .filter((row) => row.outcome === "COULD_NOT_FIX")
      .map((row) => row.title),
    evidenceFailed: work
      .filter((row) => row.evidence_state === "FAILED")
      .map((row) => row.title),
    readyToClose: work
      .filter((row) => row.evidence_state === "PASSED")
      .map((row) => row.title),
    actedFor: acted.rows.map((row) => row.title),
    assignedByGm: work
      .filter(
        (row) => row.assigned_by === "VIRTUAL_GM" && row.assigned_recently,
      )
      .map((row) => ({ title: row.title, assignedTo: row.assigned_to ?? "" })),
    closedByGm: closed.rows.map((row) => row.title),
    answered: counts.rows[0]?.answered ?? 0,
    newReports: counts.rows[0]?.new_reports ?? 0,
    setAside: counts.rows[0]?.set_aside ?? 0,
    unavailable: machines.rows
      .filter((machine) => machine.status === "UNAVAILABLE")
      .map((machine) => machine.name),
    watching: rows
      .filter((row) => row.vgm_state === "WATCHING")
      .map((row) => row.title),
    accepted: work
      .filter((row) => row.accepted_at && !row.done_at)
      .map((row) => ({ title: row.title, by: row.accepted_by ?? "" })),
    evidenceWaiting: work
      .filter((row) => row.evidence_state === "WAITING")
      .map((row) => row.title),
    machines: machines.rows.length,
    quiet: machines.rows.filter(
      (machine) =>
        machine.latest_kind === "UP" &&
        machine.latest_at !== null &&
        machine.latest_at.getTime() > dayAgo &&
        !machine.has_open,
    ).length,
    stale: machines.rows
      .filter(
        (machine) =>
          machine.latest_at !== null && machine.latest_at.getTime() <= dayAgo,
      )
      .map((machine) => machine.name),
    simulated: place.rows[0]?.mock_world === true,
    notSent: counts.rows[0]?.not_sent ?? 0,
  };
}

/**
 * The machine the script makes fail. It is chosen once and kept, so adding or
 * retiring a machine later does not move the story to a different machine.
 */
async function pinnedWeak(client: PoolClient, locationId: string, seed: number) {
  const kept = await client.query<{ mock_weak_machine: string | null }>(
    `SELECT mock_weak_machine FROM byrdview.location WHERE id = $1`,
    [locationId],
  );
  const pinned = kept.rows[0]?.mock_weak_machine;
  if (pinned) return pinned;
  const machines = await client.query<{ id: string; name: string }>(
    `SELECT id, name FROM byrdview.machine
      WHERE location_id = $1 AND retired_at IS NULL`,
    [locationId],
  );
  const weak = weakMachine(seed, machines.rows);
  if (!weak) return null;
  await client.query(
    `UPDATE byrdview.location SET mock_weak_machine = $2 WHERE id = $1`,
    [locationId, weak.id],
  );
  return weak.id;
}

/** Whether this store shows the return code on the customer page. */
async function codeOnPage(client: Pool | PoolClient, locationId: string) {
  const row = await client.query<{ decisions: unknown }>(
    `SELECT decisions FROM byrdview.location WHERE id = $1`,
    [locationId],
  );
  return decisionsFrom(row.rows[0]?.decisions).textCodeOnPage;
}

async function writeJourney(
  client: PoolClient,
  row: {
    situationId: string;
    unit: "ACCESS" | "HELP" | "REPORT" | "REMEDY" | "FOLLOW";
    customerReport: string;
    remedy: "NONE" | "PENDING";
    toldCustomer: string;
  },
) {
  await client.query(
    `INSERT INTO byrdview.journey
      (situation_id, unit, customer_report, verified_fact, remedy, told_customer, delivery)
     VALUES ($1, $2, $3, NULL, $4, $5, 'NOT_SENT')
     ON CONFLICT (situation_id) DO NOTHING`,
    [
      row.situationId,
      row.unit,
      row.customerReport,
      row.remedy,
      row.toldCustomer,
    ],
  );
}

async function recordSimulation(
  client: Pool | PoolClient,
  locationId: string,
  source: Source,
  action: string,
  chosen?: SimResult,
) {
  const sim = simulate(source, action, chosen);
  await client.query(
    `SELECT byrdview.record_provider_result($1, $2, $3, $4, $5)`,
    [locationId, sim.source, sim.action, sim.result, sim.detail],
  );
  return {
    ...sim,
    adapter: "mock" as const,
    lockMoved: false as const,
    moneySent: false as const,
    opened: false as const,
  };
}

const WATCH_LINE =
  "Keep watching. The issue stays open. Silence is not proof it is fixed. Nothing is verified.";

async function noteWatch(
  client: PoolClient,
  locationId: string,
  situationId: string,
  body: string,
) {
  await client.query(
    `INSERT INTO byrdview.follow_through
      (id, location_id, situation_id, kind, body, actor, created_at)
     VALUES ($1,$2,$3,'NOTE',$4,'VIRTUAL_GM',$5)`,
    [randomUUID(), locationId, situationId, body, new Date()],
  );
}

async function reopenWatch(
  client: PoolClient,
  locationId: string,
  situationId: string,
) {
  await client.query(
    `UPDATE byrdview.vgm_decision
        SET state = 'PROPOSED', watch_until = NULL, decided_at = NULL
      WHERE situation_id = $1`,
    [situationId],
  );
  await noteWatch(
    client,
    locationId,
    situationId,
    "It happened again during the watch. Silence was not proof. The same issue is proposed again. Nothing is verified.",
  );
}

async function watchMachine(
  client: PoolClient,
  locationId: string,
  machineId: string,
) {
  const open = await client.query<{ id: string }>(
    `SELECT s.id
       FROM byrdview.situation s
       JOIN byrdview.vgm_decision d ON d.situation_id = s.id
      WHERE s.location_id = $1
        AND s.machine_id = $2
        AND s.status = 'OPEN'
        AND s.kind = 'VGM_WATCH'
        AND d.state IN ('PROPOSED', 'AGREED', 'WATCHING')`,
    [locationId, machineId],
  );
  const until = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  for (const row of open.rows) {
    await client.query(
      `UPDATE byrdview.vgm_decision
          SET state = 'WATCHING', watch_until = $2, decided_at = now()
        WHERE situation_id = $1`,
      [row.id, until],
    );
    await noteWatch(
      client,
      locationId,
      row.id,
      `The owner marked this machine available. Watching until ${until.toISOString()}. An available mark is not a verified repair. Silence is not proof.`,
    );
  }
}

async function reviewVgm(client: PoolClient, locationId: string) {
  const problem = await client.query<{ id: string }>(
    `SELECT id FROM byrdview.problem WHERE code = 'VGM_WATCH'`,
  );
  const problemId = problem.rows[0]?.id;
  if (!problemId) return 0;
  const signals = await client.query<{
    machine_id: string;
    machine_name: string;
    kind: MachineSignalKind;
    observed_at: Date;
  }>(
    // A retired machine keeps its history but raises nothing new.
    `SELECT g.machine_id, g.machine_name, g.kind, g.observed_at
       FROM byrdview.machine_signal g
      WHERE g.location_id = $1
        AND g.observed_at > now() - interval '14 days'
        AND NOT EXISTS (
          SELECT 1 FROM byrdview.machine m
           WHERE m.location_id = g.location_id
             AND m.id = g.machine_id
             AND m.retired_at IS NOT NULL
        )`,
    [locationId],
  );
  const reports = await client.query<{
    kind: string;
    machine_id: string | null;
    machine_name: string | null;
    visitor_id: string | null;
    opened_at: Date;
  }>(
    `SELECT s.kind, s.machine_id, s.machine_name, s.visitor_id, s.opened_at
       FROM byrdview.situation s
      WHERE s.location_id = $1
        AND s.opened_at > now() - interval '14 days'
        AND NOT EXISTS (
          SELECT 1 FROM byrdview.machine m
           WHERE m.location_id = s.location_id
             AND m.id = s.machine_id
             AND m.retired_at IS NOT NULL
        )`,
    [locationId],
  );
  const hours = await client.query<{ store_open: boolean }>(
    `SELECT store_open FROM byrdview.location WHERE id = $1`,
    [locationId],
  );
  const providers = await client.query<{
    source: string;
    result: string;
    detail: string;
  }>(
    // Only after a person called a mock from the Integrations page. The rows
    // every customer report writes on its own do not raise a proposal.
    `SELECT DISTINCT ON (source) source, result, detail
       FROM byrdview.mock_vendor
      WHERE location_id = $1
        AND created_at > now() - interval '14 days'
        AND EXISTS (
          SELECT 1 FROM byrdview.audit a
           WHERE a.location_id = $1
             AND a.action = 'mock_call'
             AND a.at > now() - interval '14 days'
        )
      ORDER BY source, created_at DESC`,
    [locationId],
  );
  const scripted = await client.query<{ machine_id: string }>(
    `SELECT DISTINCT machine_id FROM byrdview.machine_signal
      WHERE location_id = $1
        AND source = 'SIMULATED'
        AND observed_at > now() - interval '14 days'`,
    [locationId],
  );
  const scriptedMachines = new Set(scripted.rows.map((row) => row.machine_id));
  const SCRIPTED_LINE =
    " These machine signals are simulated. No real machine reported them.";
  const proposals = readStore({
    now: Date.now(),
    storeOpen: hours.rows[0]?.store_open,
    providers: providers.rows,
    signals: signals.rows.map((row) => ({
      machineId: row.machine_id,
      machineName: row.machine_name,
      kind: row.kind,
      at: row.observed_at.getTime(),
    })),
    reports: reports.rows.map((row) => ({
      kind: row.kind,
      machineId: row.machine_id,
      machineName: row.machine_name,
      visitorId: row.visitor_id,
      at: row.opened_at.getTime(),
    })),
  });
  const mayAct = decisionsFrom(
    (
      await client.query<{ decisions: unknown }>(
        `SELECT decisions FROM byrdview.location WHERE id = $1`,
        [locationId],
      )
    ).rows[0]?.decisions,
  ).vgmMayAct;
  let opened = 0;
  for (const proposal of proposals) {
    if (proposal.machineId) {
      const sibling = await client.query<{
        id: string;
        state: "PROPOSED" | "AGREED" | "DECLINED" | "WATCHING";
        decided_at: Date | null;
      }>(
        `SELECT s.id, d.state, d.decided_at
           FROM byrdview.situation s
           JOIN byrdview.vgm_decision d ON d.situation_id = s.id
          WHERE s.location_id = $1
            AND s.status = 'OPEN'
            AND s.kind = 'VGM_WATCH'
            AND s.machine_id = $2
          LIMIT 1`,
        [locationId, proposal.machineId],
      );
      const same = sibling.rows[0];
      if (same) {
        if (same.state === "WATCHING" && same.decided_at) {
          const worse = await client.query(
            `SELECT 1 FROM byrdview.machine_signal
              WHERE location_id = $1
                AND machine_id = $2
                AND kind IN ('DOWN', 'FAULT')
                AND observed_at > $3
              LIMIT 1`,
            [locationId, proposal.machineId, same.decided_at],
          );
          if ((worse.rowCount ?? 0) > 0)
            await reopenWatch(client, locationId, same.id);
        }
        continue;
      }
      // Work on this machine passed its evidence check and no fault has come
      // since. The older faults are from before that work: one issue, not two.
      const settled = await client.query(
        `SELECT 1
           FROM byrdview.situation s
           JOIN byrdview.work_order w ON w.situation_id = s.id
          WHERE s.location_id = $1
            AND s.kind = 'VGM_WATCH'
            AND s.machine_id = $2
            AND w.evidence_state = 'PASSED'
            AND w.done_at IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM byrdview.machine_signal g
               WHERE g.location_id = $1
                 AND g.machine_id = $2
                 AND g.kind IN ('DOWN', 'FAULT')
                 AND g.observed_at > w.done_at
            )
          LIMIT 1`,
        [locationId, proposal.machineId],
      );
      if ((settled.rowCount ?? 0) > 0) continue;
    }
    const existing = await client.query(
      `SELECT id FROM byrdview.situation
        WHERE location_id = $1 AND dedupe_key = $2 AND status = 'OPEN'`,
      [locationId, proposal.dedupeKey],
    );
    if ((existing.rowCount ?? 0) > 0) continue;
    const situationId = randomUUID();
    const at = new Date();
    try {
      await client.query(
        `INSERT INTO byrdview.situation
          (id, location_id, problem_id, dedupe_key, source, kind, subject, title, reason, steps,
           route, status, machine_id, machine_name, action, opened_at)
         VALUES ($1,$2,$3,$4,'CUSTOM','VGM_WATCH',$5,$6,$7,$8::jsonb,'OWNER','OPEN',$9,$10,'NONE',$11)`,
        [
          situationId,
          locationId,
          problemId,
          proposal.dedupeKey,
          proposal.subject,
          proposal.title,
          proposal.machineId && scriptedMachines.has(proposal.machineId)
            ? `${proposal.reason}${SCRIPTED_LINE}`
            : proposal.reason,
          JSON.stringify([...proposal.steps]),
          proposal.machineId,
          proposal.machineName,
          at,
        ],
      );
      await client.query(
        `INSERT INTO byrdview.vgm_decision
          (id, location_id, situation_id, scenario, state, agree_label, agreed_line, declined_line, decided_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          randomUUID(),
          locationId,
          situationId,
          proposal.scenario,
          mayAct ? "AGREED" : "PROPOSED",
          proposal.agreeLabel,
          proposal.agreedLine,
          proposal.declinedLine,
          mayAct ? at : null,
        ],
      );
      if (mayAct) {
        await client.query(
          `INSERT INTO byrdview.follow_through
            (id, location_id, situation_id, kind, body, actor, created_at)
           VALUES ($1,$2,$3,'AUTHORIZED',$4,'VIRTUAL_GM',$5)`,
          [
            randomUUID(),
            locationId,
            situationId,
            "The Virtual GM acted because the owner allowed it. Nobody was sent, the lock did not move, no money was sent, and nothing is verified.",
            at,
          ],
        );
        // ACCESS_HELP unlocks go through the customer door check or a service
        // door request. The Virtual GM does not call the lock from here.
        // Machine work goes to the person the owner named on Decisions.
        if (proposal.machineId)
          await assignInTransaction(client, locationId, situationId, "VIRTUAL_GM");
      }
      await writeJourney(client, {
        situationId,
        unit: "FOLLOW",
        customerReport: proposal.reason,
        remedy: "NONE",
        toldCustomer: mayAct
          ? "The Virtual GM acted under the owner's permission. The customer was not told the door opened. The lock did not move."
          : "The customer was not told this. The Virtual GM proposed it to the owner. Nobody has been sent.",
      });
      await audit(client, locationId, "VIRTUAL_GM", mayAct ? "vgm_acted" : "vgm_proposed", {
        situationId,
        scenario: proposal.scenario,
        verified: false,
        permitted: mayAct,
      });
      opened += 1;
    } catch (error) {
      if (!uniqueViolation(error)) throw error;
    }
  }
  // Every review also judges the evidence on work that was marked done.
  await checkEvidence(client, locationId);
  return opened;
}

type StoreFacts = {
  waiting: number;
  proposals: number;
  sharedMachines: number;
  refundRepeats: number;
  safetyRepeats: number;
};

function blankFacts(): StoreFacts {
  return {
    waiting: 0,
    proposals: 0,
    sharedMachines: 0,
    refundRepeats: 0,
    safetyRepeats: 0,
  };
}

async function storeFacts(pool: Pool, ids: string[]) {
  const facts = new Map<string, StoreFacts>();
  for (const id of ids) facts.set(id, blankFacts());
  if (ids.length === 0) return facts;
  const waiting = await pool.query<{ location_id: string; n: number }>(
    `SELECT location_id, count(*)::int AS n
       FROM byrdview.situation
      WHERE location_id = ANY($1::uuid[])
        AND status = 'OPEN'
        AND route = 'OWNER'
        AND kind <> 'VGM_WATCH'
      GROUP BY location_id`,
    [ids],
  );
  const proposals = await pool.query<{ location_id: string; n: number }>(
    `SELECT s.location_id, count(*)::int AS n
       FROM byrdview.vgm_decision d
       JOIN byrdview.situation s ON s.id = d.situation_id
      WHERE s.location_id = ANY($1::uuid[])
        AND s.status = 'OPEN'
        AND d.state = 'PROPOSED'
      GROUP BY s.location_id`,
    [ids],
  );
  const shared = await pool.query<{ location_id: string; n: number }>(
    `SELECT location_id, count(*)::int AS n
       FROM (
         SELECT location_id, machine_id
           FROM byrdview.situation
          WHERE location_id = ANY($1::uuid[])
            AND status = 'OPEN'
            AND source = 'CUSTOM'
            AND machine_id IS NOT NULL
            AND visitor_id IS NOT NULL
          GROUP BY location_id, machine_id
         HAVING count(DISTINCT visitor_id) >= 2
       ) machines
      GROUP BY location_id`,
    [ids],
  );
  const cards = await pool.query<{
    location_id: string;
    machine_id: string | null;
    visitor_id: string | null;
  }>(
    `SELECT location_id, machine_id, visitor_id
       FROM byrdview.situation
      WHERE location_id = ANY($1::uuid[])
        AND kind = 'CARD_NO_START'
        AND opened_at > now() - interval '7 days'`,
    [ids],
  );
  const safety = await pool.query<{
    location_id: string;
    kind: string;
    n: number;
  }>(
    `SELECT location_id, kind, count(*)::int AS n
       FROM byrdview.situation
      WHERE location_id = ANY($1::uuid[])
        AND kind IN ('WET_FLOOR', 'ACCESS_HELP')
        AND opened_at > now() - interval '7 days'
      GROUP BY location_id, kind`,
    [ids],
  );
  const add = (
    rows: { location_id: string; n: number }[],
    key: keyof StoreFacts,
  ) => {
    for (const row of rows) {
      const fact = facts.get(row.location_id) ?? blankFacts();
      fact[key] = row.n;
      facts.set(row.location_id, fact);
    }
  };
  add(waiting.rows, "waiting");
  add(proposals.rows, "proposals");
  add(shared.rows, "sharedMachines");
  const refundByStore = new Map<string, number>();
  const cardByMachine = new Map<string, number>();
  const cardByVisitor = new Map<string, number>();
  for (const row of cards.rows) {
    if (row.machine_id)
      cardByMachine.set(
        `${row.location_id}:${row.machine_id}`,
        (cardByMachine.get(`${row.location_id}:${row.machine_id}`) ?? 0) + 1,
      );
    if (row.visitor_id)
      cardByVisitor.set(
        `${row.location_id}:${row.visitor_id}`,
        (cardByVisitor.get(`${row.location_id}:${row.visitor_id}`) ?? 0) + 1,
      );
  }
  for (const [key, count] of cardByMachine) {
    if (count < 3) continue;
    const locationId = key.slice(0, key.indexOf(":"));
    refundByStore.set(locationId, (refundByStore.get(locationId) ?? 0) + 1);
  }
  for (const [key, count] of cardByVisitor) {
    if (count < 2) continue;
    const locationId = key.slice(0, key.indexOf(":"));
    refundByStore.set(locationId, (refundByStore.get(locationId) ?? 0) + 1);
  }
  for (const [locationId, count] of refundByStore) {
    const fact = facts.get(locationId) ?? blankFacts();
    fact.refundRepeats = count;
    facts.set(locationId, fact);
  }
  for (const row of safety.rows) {
    if (row.n < 2) continue;
    const fact = facts.get(row.location_id) ?? blankFacts();
    fact.safetyRepeats += 1;
    facts.set(row.location_id, fact);
  }
  return facts;
}

export function createPool(connectionString: string) {
  return new Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 10000,
  });
}

export async function migrate(
  pool: Pool,
  codes: { roundRock: string; cedarPark: string },
) {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(84217001)");
    await client.query(SCHEMA);
    await ensureColumns(client);
    await client.query(GATES);
    await client.query(
      "INSERT INTO byrdview.schema_version (version) VALUES (1) ON CONFLICT DO NOTHING",
    );
    await client.query(
      "INSERT INTO byrdview.schema_version (version) VALUES (2) ON CONFLICT DO NOTHING",
    );
    const existing = await client.query<{ id: string }>(
      "SELECT id FROM byrdview.location LIMIT 1",
    );
    if (existing.rowCount === 0) {
      if (codes.roundRock.length < 8 || codes.cedarPark.length < 8)
        throw new Error("Refusing to invent store codes in production.");
      await seed(client, codes);
    }
    await ensureVisitProblems(client);
    await installPeopleAndAccess(client);
    await applyManyStores(client);
    return { seeded: existing.rowCount === 0 };
  } finally {
    await client.query("SELECT pg_advisory_unlock(84217001)");
    client.release();
  }
}

async function ensureVisitProblems(client: PoolClient) {
  await client.query(
    `INSERT INTO byrdview.problem
      (id, code, source, title, summary, customer_facing, self_action, safety, wait, system, added_by)
     VALUES (
       'aaaaaaaa-0000-4000-8000-000000000008',
       'WET_FLOOR',
       'CUSTOM',
       'Wet floor',
       'A customer reported a wet floor. The report is not a verified cleanup.',
       true,
       NULL,
       false,
       'NONE',
       true,
       NULL
     )
     ON CONFLICT (code) DO NOTHING`,
  );
  await client.query(
    `INSERT INTO byrdview.selection (location_id, problem_id, enabled, path, customized)
     SELECT l.id, p.id, true, 'OWNER', false
       FROM byrdview.location l
       JOIN byrdview.problem p ON p.code = 'WET_FLOOR'
     ON CONFLICT (location_id, problem_id) DO UPDATE
       SET path = 'OWNER', enabled = true`,
  );
  await client.query(
    `INSERT INTO byrdview.problem
      (id, code, source, title, summary, customer_facing, self_action, safety, wait, system, added_by)
     VALUES (
       'aaaaaaaa-0000-4000-8000-000000000009',
       'ACCESS_HELP',
       'CUSTOM',
       'Cannot get in',
       'A customer could not get in. Entry was not restored.',
       true,
       NULL,
       false,
       'NONE',
       true,
       NULL
     )
     ON CONFLICT (code) DO NOTHING`,
  );
  await client.query(
    `INSERT INTO byrdview.selection (location_id, problem_id, enabled, path, customized)
     SELECT l.id, p.id, true, 'OWNER', false
       FROM byrdview.location l
       JOIN byrdview.problem p ON p.code = 'ACCESS_HELP'
     ON CONFLICT (location_id, problem_id) DO UPDATE
       SET path = 'OWNER', enabled = true`,
  );
  await client.query(
    `UPDATE byrdview.problem
        SET safety = true
      WHERE code IN ('WET_FLOOR', 'ACCESS_HELP')`,
  );
}

async function seed(
  client: PoolClient,
  codes: { roundRock: string; cedarPark: string },
) {
  const places = [
    [
      ROUND,
      "round-rock",
      "Round Rock",
      "Round Rock",
      hashCode(codes.roundRock),
    ],
    [
      CEDAR,
      "cedar-park",
      "Cedar Park",
      "Cedar Park",
      hashCode(codes.cedarPark),
    ],
  ] as const;
  for (const place of places) {
    await client.query(
      `INSERT INTO byrdview.location
        (id, slug, name, city, code_hash, store_open, mark_unavailable_allowed, credit_limit_cents)
       VALUES ($1, $2, $3, $4, $5, true, true, NULL)`,
      [...place],
    );
    for (const machine of MACHINES) {
      await client.query(
        `INSERT INTO byrdview.machine (location_id, id, name, kind, status)
         VALUES ($1, $2, $3, $4, 'AVAILABLE')`,
        [place[0], machine.id, machine.name, machine.kind],
      );
    }
  }
  for (const [index, problem] of SEED_PROBLEMS.entries()) {
    const id = `aaaaaaaa-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
    await client.query(
      `INSERT INTO byrdview.problem
        (id, code, source, title, summary, customer_facing, self_action, safety, wait, system, added_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, NULL)`,
      [
        id,
        problem.code,
        problem.source,
        problem.title,
        problem.summary,
        problem.customerFacing,
        problem.selfAction,
        problem.safety,
        problem.wait,
      ],
    );
    for (const locationId of [ROUND, CEDAR]) {
      await client.query(
        `INSERT INTO byrdview.selection
          (location_id, problem_id, enabled, path, customized)
         VALUES ($1, $2, true, $3, false)`,
        [locationId, id, defaultPath(problem.code)],
      );
    }
  }
}

export function createDuty(pool: Pool, bus: Bus) {
  const tx = async <T>(run: (client: PoolClient) => Promise<T>) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL statement_timeout = '20s'");
      const result = await run(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  };

  const publish = async (locationId: string, token?: string | null) => {
    try {
      const seq = await bus.tick(locationId);
      await bus.publish(locationChannel(locationId), String(seq));
      if (token) await bus.publish(talkChannel(token), "changed");
    } catch (error) {
      console.error(
        "Live update was not published. The database write is kept.",
        error instanceof Error ? error.message : "REDIS",
      );
    }
  };

  return {
    async signIn(code: string) {
      const rows = await pool.query<LocationRow>(
        "SELECT id, name, code_hash FROM byrdview.location",
      );
      for (const row of rows.rows) {
        if (checkCode(code, row.code_hash))
          return { id: row.id, name: row.name };
      }
      return null;
    },

    async registerOperator(input: Record<string, unknown>) {
      const email = normalizeEmail(input.email);
      const name = normalizeName(input.name);
      const business = normalizeName(input.business);
      const password = input.password;
      if (!email || !name || !business || !acceptedPassword(password))
        throw new StoreError("BAD_ACCOUNT");
      try {
        const created = await pool.query<{
          tenant_id: string;
          principal_id: string;
        }>(
          `SELECT tenant_id, principal_id
           FROM freebyrd_identity_scope.register_operator_v1($1, $2, $3, $4)`,
          [email, name, business, hashPassword(password)],
        );
        const row = created.rows[0];
        if (!row) throw new StoreError("BAD_ACCOUNT");
        return {
          tenantId: row.tenant_id,
          principalId: row.principal_id,
          displayName: name,
        };
      } catch (error) {
        throw accountError(error);
      }
    },

    async onboardStore(
      session: { tenantId: string; principalId: string },
      input: Record<string, unknown>,
    ) {
      const name = normalizeName(input.name);
      const city = normalizeName(input.city);
      const address = normalizeAddress(input.address);
      const base = name ? slugFromName(name) : null;
      const storeOpen = input.storeOpen;
      const ceiling = ceilingCents(input.ceiling);
      if (
        !name ||
        !city ||
        !address ||
        !base ||
        typeof storeOpen !== "boolean" ||
        ceiling === null ||
        input.simulated !== true
      )
        throw new StoreError("BAD_ACCOUNT");
      const codeHash = hashCode(randomBytes(24).toString("base64url"));
      let slug = base;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          return await tx(async (client) => {
            const created = await client.query<{ location_id: string }>(
              `SELECT freebyrd_tenant_location.onboard_store_v1($1, $2, $3, $4, $5) AS location_id`,
              [session.tenantId, session.principalId, name, city, slug],
            );
            const id = created.rows[0]?.location_id;
            if (!id) throw new StoreError("BAD_ACCOUNT");
            await insertConsoleStore(client, {
              id,
              slug,
              name,
              city,
              streetAddress: address,
              codeHash,
              storeOpen,
              creditLimitCents: ceiling,
              simulationAck: true,
            });
            return { id, slug, name };
          });
        } catch (error) {
          if (!slugTaken(error) || attempt === 4) throw accountError(error);
          const suffix = `-${attempt + 2}`;
          slug =
            slugFromName(`${base.slice(0, 48 - suffix.length)}${suffix}`) ??
            base;
        }
      }
      throw new StoreError("SLUG_IN_USE");
    },

    async listStores(session: { tenantId: string; principalId: string }) {
      const rows = await pool.query<{
        location_id: string;
        display_name: string;
        city: string;
      }>(
        `SELECT location_id, display_name, city
           FROM freebyrd_identity_scope.list_stores_v1($1, $2)`,
        [session.tenantId, session.principalId],
      );
      return rows.rows.map((row) => ({
        id: row.location_id,
        name: row.display_name,
        city: row.city,
      }));
    },

    async portfolio(session: {
      tenantId: string;
      principalId: string;
      locationId: string | null;
    }) {
      const stores = await this.listStores(session);
      const facts = await storeFacts(
        pool,
        stores.map((store) => store.id),
      );
      return {
        stores: stores.map((store) => ({
          ...store,
          current: store.id === session.locationId,
          ...(facts.get(store.id) ?? blankFacts()),
        })),
      };
    },

    async platformOverview() {
      const places = await pool.query<{
        id: string;
        name: string;
        city: string;
        tenant_id: string | null;
      }>(
        `SELECT l.id, l.name, l.city, b.tenant_id
           FROM byrdview.location l
           LEFT JOIN byrdview.desk_binding b ON b.location_id = l.id
          ORDER BY l.city, l.name`,
      );
      const facts = await storeFacts(
        pool,
        places.rows.map((place) => place.id),
      );
      const groups = new Map<
        string,
        {
          title: string;
          stores: {
            id: string;
            name: string;
            city: string;
            activated: false;
            waiting: number;
            proposals: number;
            sharedMachines: number;
            refundRepeats: number;
            safetyRepeats: number;
          }[];
        }
      >();
      let businessCount = 0;
      for (const place of places.rows) {
        const key = place.tenant_id ?? "none";
        let group = groups.get(key);
        if (!group) {
          businessCount += key === "none" ? 0 : 1;
          group = {
            title: key === "none" ? "No business record" : `Business ${businessCount}`,
            stores: [],
          };
          groups.set(key, group);
        }
        group.stores.push({
          id: place.id,
          name: place.name,
          city: place.city,
          activated: false,
          ...(facts.get(place.id) ?? blankFacts()),
        });
      }
      return { businesses: [...groups.values()] };
    },

    async rememberStore(
      session: { tenantId: string; principalId: string },
      locationId: string,
    ) {
      const remembered = await pool.query<{ remember_store_v1: string | null }>(
        `SELECT freebyrd_identity_scope.remember_store_v1($1, $2, $3)`,
        [session.tenantId, session.principalId, locationId],
      );
      const id = remembered.rows[0]?.remember_store_v1;
      if (!id) return null;
      const place = await pool.query<{ name: string }>(
        "SELECT name FROM byrdview.location WHERE id = $1",
        [id],
      );
      const name = place.rows[0]?.name;
      return name ? { id, name } : null;
    },

    async desksFor(session: {
      locationId: string | null;
      principalId: string;
      accountKind: "OPERATOR" | "STAFF";
    }) {
      const all = ["OWNER", "MANAGER", "SERVICE"] as const;
      if (!session.locationId) return [];
      if (session.accountKind === "OPERATOR") return [...all];
      const member = await pool.query(
        `SELECT 1 FROM byrdview.staff_role
          WHERE location_id = $1 AND principal_id = $2`,
        [session.locationId, session.principalId],
      );
      // Removing a person deletes this row. No row means no desk at this store.
      if (member.rowCount === 0) return [];
      const rows = await pool.query<{ desk: (typeof all)[number] }>(
        `SELECT desk FROM byrdview.desk_grant
          WHERE location_id = $1 AND principal_id = $2`,
        [session.locationId, session.principalId],
      );
      if (rows.rows.length === 0) return [...all];
      return all.filter((desk) => rows.rows.some((row) => row.desk === desk));
    },

    async registerStaff(
      session: { tenantId: string; principalId: string; locationId: string },
      input: Record<string, unknown>,
    ) {
      const email = normalizeEmail(input.email);
      const name = normalizeName(input.name);
      const password = oneTimePassword();
      const role = input.role == null ? "ATTENDANT" : input.role;
      const desks = chosenDesks(input.desks);
      if (!email || !name || role !== "ATTENDANT" || desks.length === 0)
        throw new StoreError("BAD_ACCOUNT");
      try {
        const created = await pool.query<{ principal_id: string }>(
          `SELECT freebyrd_identity_scope.register_staff_v1($1, $2, $3, $4, $5, $6) AS principal_id`,
          [
            session.tenantId,
            session.principalId,
            session.locationId,
            email,
            name,
            hashPassword(password),
          ],
        );
        const principalId = created.rows[0]?.principal_id;
        if (!principalId) throw new StoreError("BAD_ACCOUNT");
        await pool.query(
          `INSERT INTO byrdview.staff_role (location_id, email, role, principal_id)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (location_id, email)
           DO UPDATE SET role = EXCLUDED.role, principal_id = EXCLUDED.principal_id`,
          [session.locationId, email, role, principalId],
        );
        await pool.query(
          `DELETE FROM byrdview.desk_grant
            WHERE location_id = $1 AND principal_id = $2`,
          [session.locationId, principalId],
        );
        for (const desk of desks) {
          await pool.query(
            `INSERT INTO byrdview.desk_grant (location_id, principal_id, desk)
             VALUES ($1, $2, $3)`,
            [session.locationId, principalId, desk],
          );
        }
        // The new person starts at this store, so sign-in lands on a desk.
        await pool.query(
          `SELECT freebyrd_identity_scope.remember_store_v1($1, $2, $3)`,
          [session.tenantId, principalId, session.locationId],
        );
        await queueOutbox(pool, {
          locationId: session.locationId,
          channel: "EMAIL",
          audience: "STAFF",
          to: email,
          kind: "STAFF_INVITE",
          body: `${name} was added to this store. The invite email was not sent. The one-time password was shown once to the owner.`,
        });
        await audit(pool, session.locationId, "OWNER", "person_added", {
          email,
          desks,
          emailSent: false,
        });
        return {
          principalId,
          email,
          displayName: name,
          password,
          role,
          desks,
          delivered: false,
        };
      } catch (error) {
        throw accountError(error);
      }
    },

    async login(emailInput: unknown, password: unknown) {
      const email = normalizeEmail(emailInput);
      const candidate = typeof password === "string" ? password : "";
      if (!email || candidate.length < 1 || candidate.length > 128) {
        verifyPassword("invalid", paddingVerifier);
        return null;
      }
      let row:
        | {
            tenant_id: string;
            principal_id: string;
            location_id: string | null;
            password_verifier: string;
            account_kind: "OPERATOR" | "STAFF";
            display_name: string;
          }
        | undefined;
      try {
        const found = await pool.query<{
          tenant_id: string;
          principal_id: string;
          location_id: string | null;
          password_verifier: string;
          account_kind: "OPERATOR" | "STAFF";
          display_name: string;
        }>(
          `SELECT tenant_id, principal_id, location_id, password_verifier, account_kind, display_name
           FROM freebyrd_identity_scope.lookup_login_v1($1)`,
          [email],
        );
        row = found.rows[0];
      } catch (error) {
        throw accountError(error);
      }
      const matches = verifyPassword(
        candidate,
        row?.password_verifier ?? paddingVerifier,
      );
      if (!row || !matches) return null;
      let member = true;
      if (row.account_kind === "STAFF") {
        // People added before the account link existed are linked on sign-in.
        // An email belongs to one account, so the email is enough to match.
        await pool.query(
          `UPDATE byrdview.staff_role
              SET principal_id = $1
            WHERE email = $2 AND principal_id IS NULL`,
          [row.principal_id, email],
        );
        // Removing a person deletes their row. No row at any store: no sign-in.
        const stores = await pool.query(
          `SELECT 1 FROM byrdview.staff_role WHERE principal_id = $1 LIMIT 1`,
          [row.principal_id],
        );
        member = (stores.rowCount ?? 0) > 0;
      }
      return {
        tenantId: row.tenant_id,
        principalId: row.principal_id,
        locationId: row.location_id,
        accountKind: row.account_kind,
        displayName: row.display_name,
        member,
      };
    },

    async locationBySlug(slug: string) {
      const rows = await pool.query<{ id: string }>(
        "SELECT id FROM byrdview.location WHERE slug = $1 OR public_id = $1",
        [slug],
      );
      return rows.rows[0]?.id ?? null;
    },

    async placeCard(slug: string) {
      const rows = await pool.query<{
        name: string;
        city: string;
        id: string;
        slug: string;
        public_id: string | null;
        store_open: boolean;
        hours_enabled: boolean;
        open_minute: number | null;
        close_minute: number | null;
        question_notes: unknown;
        decisions: unknown;
      }>(
        `SELECT id, name, city, slug, public_id, store_open, hours_enabled, open_minute, close_minute, question_notes, decisions
           FROM byrdview.location WHERE slug = $1 OR public_id = $1`,
        [slug],
      );
      const place = rows.rows[0];
      if (!place) return null;
      const machines = await pool.query<{
        id: string;
        name: string;
        kind: MachineKind;
        status: Machine["status"];
      }>(
        `SELECT id, name, kind, status FROM byrdview.machine
          WHERE location_id = $1 AND retired_at IS NULL
          ORDER BY id`,
        [place.id],
      );
      const reports = await pool.query<{
        machine_id: string;
        reporters: number;
      }>(
        `SELECT machine_id, count(DISTINCT visitor_id)::int AS reporters
           FROM byrdview.situation
          WHERE location_id = $1
            AND status = 'OPEN'
            AND source = 'CUSTOM'
            AND machine_id IS NOT NULL
            AND visitor_id IS NOT NULL
          GROUP BY machine_id`,
        [place.id],
      );
      const reporters = new Map(
        reports.rows.map((row) => [row.machine_id, row.reporters]),
      );
      return {
        name: place.name,
        city: place.city,
        slug: place.slug,
        publicId: place.public_id,
        storeOpen: place.store_open,
        hoursEnabled: place.hours_enabled,
        openMinute: place.open_minute,
        closeMinute: place.close_minute,
        machines: machines.rows.map((machine) => ({
          ...machine,
          reporters: reporters.get(machine.id) ?? 0,
        })),
        guides: storeGuides(notesOf(place.question_notes)),
        emergencyScript: decisionsFrom(place.decisions).emergencyScript,
        integrations: "SIMULATED" as const,
        wdf: await publicSeams(pool, place.id),
      };
    },

    async openVisits(slug: string, visitorId: string) {
      const locationId = await this.locationBySlug(slug);
      if (!locationId) return [];
      const rows = await pool.query<{
        title: string;
        customer_token: string;
        unit: string | null;
      }>(
        `SELECT s.title, s.customer_token, j.unit
           FROM byrdview.situation s
           LEFT JOIN byrdview.journey j ON j.situation_id = s.id
          WHERE s.location_id = $1
            AND s.visitor_id = $2
            AND s.status = 'OPEN'
            AND s.customer_token IS NOT NULL
          ORDER BY s.opened_at DESC
          LIMIT 20`,
        [locationId, visitorId],
      );
      return rows.rows.map((row) => ({
        title: row.title,
        path: `/talk/${row.customer_token}`,
        line: "Recorded. Not verified. No message was sent.",
        unit: row.unit,
      }));
    },

    async knownPlace(slug: string) {
      const location = await pool.query<{ id: string }>(
        `SELECT id FROM byrdview.location WHERE slug = $1 OR public_id = $1`,
        [slug],
      );
      return Boolean(location.rows[0]);
    },

    async visitorHere(slug: string, visitorId: string) {
      const location = await pool.query<{ id: string }>(
        `SELECT id FROM byrdview.location WHERE slug = $1 OR public_id = $1`,
        [slug],
      );
      const locationId = location.rows[0]?.id;
      if (!locationId) return null;
      return standingOf(pool, locationId, visitorId);
    },

    async registerVisitor(
      slug: string,
      draft: { name: string; phone: string; email?: string | null },
    ) {
      return tx(async (client) => {
        const location = await client.query<{ id: string }>(
          `SELECT id FROM byrdview.location WHERE slug = $1 OR public_id = $1`,
          [slug],
        );
        const locationId = location.rows[0]?.id;
        if (!locationId) return null;
        const inserted = await client.query<{ id: string; name: string }>(
          `INSERT INTO byrdview.visitor (id, phone, name)
           VALUES ($1, $2, $3)
           ON CONFLICT (phone) DO NOTHING
           RETURNING id, name`,
          [randomUUID(), draft.phone, draft.name],
        );
        let visitor = inserted.rows[0];
        const created = Boolean(visitor);
        if (!visitor) {
          const existing = await client.query<{ id: string; name: string }>(
            `SELECT id, name FROM byrdview.visitor WHERE phone = $1`,
            [draft.phone],
          );
          visitor = existing.rows[0];
          if (!visitor) throw new StoreError("BAD_ACCOUNT");
        }
        if (created) {
          await client.query(
            `INSERT INTO byrdview.visitor_store (visitor_id, location_id)
             VALUES ($1, $2)
             ON CONFLICT DO NOTHING`,
            [visitor.id, locationId],
          );
        }
        // A phone number alone must not change a registered customer's email.
        if (draft.email && created) {
          await client.query(
            `UPDATE byrdview.visitor SET email = $2 WHERE id = $1`,
            [visitor.id, draft.email],
          );
        }
        const view = await standingOf(client, locationId, visitor.id);
        if (!view) throw new StoreError("BAD_ACCOUNT");
        const door = created ? view.door : "verify";
        const issued = created
          ? null
          : await issueChallenge(client, locationId, visitor.id);
        const onPage = await codeOnPage(client, locationId);
        // With "prefer a text" the code goes only to the simulated outbox.
        const code = onPage ? issued : null;
        await audit(client, locationId, "CUSTOMER", "visitor_register", {
          visitorId: visitor.id,
          created,
          door,
          lockMoved: false,
        });
        return {
          created,
          visitorId: visitor.id,
          name: view.name,
          door,
          code,
          codeDelivery: onPage ? ("page" as const) : ("text" as const),
          lockMoved: false as const,
        };
      });
    },

    /**
     * Whether this phone may take the door check. Null when the store or
     * visitor is unknown. Throws BAD_ACCOUNT when a return code is still open.
     */
    async authorizeDoor(slug: string, visitorId: string) {
      const location = await pool.query<{ id: string }>(
        `SELECT id FROM byrdview.location WHERE slug = $1 OR public_id = $1`,
        [slug],
      );
      const locationId = location.rows[0]?.id;
      if (!locationId) return null;
      const visitor = await pool.query(
        `SELECT id FROM byrdview.visitor WHERE id = $1`,
        [visitorId],
      );
      if (visitor.rowCount === 0) return null;
      const pending = await pool.query(
        `SELECT 1 FROM byrdview.visitor_challenge
          WHERE visitor_id = $1 AND location_id = $2
            AND used_at IS NULL AND expires_at > now()`,
        [visitorId, locationId],
      );
      if ((pending.rowCount ?? 0) > 0) throw new StoreError("BAD_ACCOUNT");
      return { locationId };
    },

    /**
     * Whether this visitor already asked Rhombus to unlock in the current
     * door window. Used so a second tap does not call unlock again.
     */
    async recentDoorUnlock(slug: string, visitorId: string) {
      const rows = await pool.query<{
        unlock_outcome: "ACCEPTED" | "REFUSED";
        unlock_detail: string | null;
      }>(
        `SELECT d.unlock_outcome, d.unlock_detail
           FROM byrdview.door_recognition d
           JOIN byrdview.location l ON l.id = d.location_id
          WHERE d.visitor_id = $1
            AND (l.slug = $2 OR l.public_id = $2)
            AND d.unlock_outcome IN ('ACCEPTED', 'REFUSED')
            AND d.created_at > now() - ($3::text || ' milliseconds')::interval
          ORDER BY d.created_at DESC
          LIMIT 1`,
        [visitorId, slug, String(DOOR_WINDOW_MS)],
      );
      const row = rows.rows[0];
      if (!row) return null;
      return {
        outcome: row.unlock_outcome,
        detail:
          row.unlock_detail ??
          "Unlock was already asked in this visit. The lock was not asked again.",
      };
    },

    async recognizeDoor(
      slug: string,
      visitorId: string,
      unlock: {
        outcome: "ACCEPTED" | "REFUSED" | "OFF" | "NOT_SENT";
        detail: string;
      } = {
        outcome: "OFF",
        detail:
          "Rhombus door unlock is not configured. The phone was recognized. The lock did not move.",
      },
    ) {
      return tx(async (client) => {
        const location = await client.query<{ id: string }>(
          `SELECT id FROM byrdview.location WHERE slug = $1 OR public_id = $1`,
          [slug],
        );
        const locationId = location.rows[0]?.id;
        if (!locationId) return null;
        const visitor = await client.query(
          `SELECT id FROM byrdview.visitor WHERE id = $1`,
          [visitorId],
        );
        if (visitor.rowCount === 0) return null;
        const pending = await client.query(
          `SELECT 1 FROM byrdview.visitor_challenge
            WHERE visitor_id = $1 AND location_id = $2
              AND used_at IS NULL AND expires_at > now()`,
          [visitorId, locationId],
        );
        if ((pending.rowCount ?? 0) > 0) throw new StoreError("BAD_ACCOUNT");
        await client.query(
          `INSERT INTO byrdview.visitor_store (visitor_id, location_id)
           VALUES ($1, $2)
           ON CONFLICT DO NOTHING`,
          [visitorId, locationId],
        );
        const detail = plainLine(unlock.detail, 240) || unlock.detail.slice(0, 240);
        await client.query(
          `INSERT INTO byrdview.door_recognition
             (id, visitor_id, location_id, result, lock_moved, unlock_outcome, unlock_detail)
           VALUES ($1, $2, $3, 'RECOGNIZED_ON_PHONE', false, $4, $5)`,
          [randomUUID(), visitorId, locationId, unlock.outcome, detail],
        );
        const view = await standingOf(client, locationId, visitorId);
        if (!view) return null;
        await audit(client, locationId, "CUSTOMER", "door_recognition", {
          visitorId,
          lockMoved: false,
          verified: false,
          unlock: unlock.outcome,
        });
        return {
          ...view,
          unlock: unlock.outcome,
          unlockDetail: detail,
          lockMoved: false as const,
        };
      });
    },

    async prepareReturn(slug: string, visitorId: string) {
      return tx(async (client) => {
        const location = await client.query<{ id: string }>(
          `SELECT id FROM byrdview.location WHERE slug = $1 OR public_id = $1`,
          [slug],
        );
        const locationId = location.rows[0]?.id;
        if (!locationId) return null;
        const view = await standingOf(client, locationId, visitorId);
        if (!view) return null;
        const issued = await issueChallenge(client, locationId, visitorId);
        const onPage = await codeOnPage(client, locationId);
        await recordSimulation(client, locationId, "text", "return-code");
        return {
          door: "verify" as const,
          code: onPage ? issued : null,
          codeDelivery: onPage ? ("page" as const) : ("text" as const),
          lockMoved: false as const,
        };
      });
    },

    async acceptReturnCode(slug: string, visitorId: string, code: string) {
      return tx(async (client) => {
        const location = await client.query<{ id: string }>(
          `SELECT id FROM byrdview.location WHERE slug = $1 OR public_id = $1`,
          [slug],
        );
        const locationId = location.rows[0]?.id;
        if (!locationId) return null;
        const matched = await client.query<{ id: string }>(
          `SELECT id FROM byrdview.visitor_challenge
            WHERE visitor_id = $1 AND location_id = $2 AND code = $3
              AND used_at IS NULL AND expires_at > now()
            ORDER BY created_at DESC
            LIMIT 1`,
          [visitorId, locationId, code],
        );
        const challenge = matched.rows[0];
        if (!challenge) return null;
        await client.query(
          `UPDATE byrdview.visitor_challenge SET used_at = now() WHERE id = $1`,
          [challenge.id],
        );
        const view = await standingOf(client, locationId, visitorId);
        if (!view) return null;
        await audit(client, locationId, "CUSTOMER", "return_code", {
          visitorId,
          lockMoved: false,
        });
        return {
          name: view.name,
          door: "needed" as const,
          lockMoved: false as const,
        };
      });
    },

    async reportVisit(slug: string, report: VisitReport, visitorId: string) {
      const result = await tx(async (client) => {
        const location = await client.query<{ id: string }>(
          `SELECT id FROM byrdview.location WHERE slug = $1 OR public_id = $1 FOR UPDATE`,
          [slug],
        );
        const locationId = location.rows[0]?.id;
        if (!locationId) return null;
        const standing = await standingOf(client, locationId, visitorId);
        if (!standing) throw new StoreError("BAD_ACCOUNT");
        let foundMachine: { id: string; name: string } | undefined;
        if (report.machineId) {
          const machine = await client.query<{ id: string; name: string }>(
            `SELECT id, name FROM byrdview.machine
              WHERE location_id = $1 AND id = $2 AND retired_at IS NULL`,
            [locationId, report.machineId],
          );
          foundMachine = machine.rows[0];
          if (!foundMachine) throw new StoreError("UNKNOWN_MACHINE");
        } else if (
          report.kind !== "WET_FLOOR" &&
          report.kind !== "ACCESS_HELP"
        ) {
          throw new StoreError("UNKNOWN_MACHINE");
        }
        const problem = await client.query<{ id: string; title: string }>(
          `SELECT id, title FROM byrdview.problem WHERE code = $1`,
          [report.kind],
        );
        const foundProblem = problem.rows[0];
        if (!foundProblem) throw new StoreError("UNKNOWN_EVENT");
        const placeName = foundMachine?.name ?? "the store";
        const choice = await client.query<{
          enabled: boolean | null;
          path: string | null;
          credit_limit_cents: number | null;
        }>(
          `SELECT s.enabled, s.path, l.credit_limit_cents
             FROM byrdview.location l
             LEFT JOIN byrdview.selection s
               ON s.location_id = l.id AND s.problem_id = $2
            WHERE l.id = $1`,
          [locationId, foundProblem.id],
        );
        const policy = choice.rows[0];
        if (policy?.enabled === false) throw new StoreError("BAD_SETTINGS");
        const dayKey =
          report.machineId &&
          (report.kind === "WILL_NOT_START" || report.kind === "CARD_NO_START")
            ? machineDayKey(report.machineId, report.kind, new Date())
            : null;
        const key = dayKey ?? visitKey(visitorId, report.machineId, report.kind);
        const open = await client.query<SituationRow>(
          `SELECT * FROM byrdview.situation
            WHERE location_id = $1 AND dedupe_key = $2 AND status = 'OPEN'
            FOR UPDATE`,
          [locationId, key],
        );
        const current = open.rows[0];
        if (current?.customer_token) {
          const convo = await client.query<{ state: string }>(
            `SELECT state FROM byrdview.conversation WHERE situation_id = $1`,
            [current.id],
          );
          const state = convo.rows[0]?.state;
          if (state === "AWAITING" || state === "CLARIFY") {
            await client.query(
              `INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
               VALUES ($1, $2, 'CUSTOMER', $3, now())`,
              [randomUUID(), current.id, report.text],
            );
            const again = lookupLine(report.lookup, "customer");
            if (again) {
              await client.query(
                `INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
                 VALUES ($1, $2, 'CUSTOMER', $3, now())`,
                [randomUUID(), current.id, again],
              );
            }
            await client.query(
              `UPDATE byrdview.situation
                  SET visitor_id = COALESCE(visitor_id, $2)
                WHERE id = $1`,
              [current.id, visitorId],
            );
          }
          if (dayKey) {
            const joined = await rememberCustomer(client, current.id, visitorId);
            if (joined.reporters >= 2) {
              await markSuspected(client, {
                locationId,
                situationId: current.id,
                title: current.title,
              });
            }
          }
          return {
            created: false,
            path: `/talk/${current.customer_token}`,
            locationId,
          };
        }
        if (dayKey && report.machineId) {
          const reopened = await reopenMachineIncident(client, {
            locationId,
            machineId: report.machineId,
            kind: report.kind,
            visitorId,
            text: report.text,
          });
          if (reopened) {
            return {
              created: false,
              path: `/talk/${reopened.token}`,
              locationId,
            };
          }
        }
        const situationId = randomUUID();
        const token = randomBytes(16).toString("hex");
        const opened = new Date();
        const title = foundMachine
          ? `${foundProblem.title} · ${foundMachine.name}`
          : foundProblem.title;
        const said = lookupLine(report.lookup, "desk");
        const told = lookupLine(report.lookup, "customer");
        const route =
          report.kind === "ACCESS_HELP" ||
          report.kind === "WET_FLOOR" ||
          policy?.path === "OWNER"
            ? "OWNER"
            : "MANAGER";
        const steps =
          report.kind === "WET_FLOOR"
            ? [
                "The customer reported a wet floor.",
                "Stay clear and watch footing. Cleanup and a person coming are not promised.",
                "The outcome is not verified.",
              ]
            : report.kind === "ACCESS_HELP"
              ? [
                  "The customer could not get in.",
                  "Entry was not restored. The door is not connected.",
                  "This is not a release.",
                ]
              : report.kind === "CARD_NO_START"
                ? [
                    "The customer reported a card charge and that the machine did not start. That is not a verified charge.",
                    "No refund has been sent.",
                    "The outcome is not verified.",
                  ]
                : [
                    "The customer reported that the machine did not start. That is not a verified failure.",
                    "Nothing here has been checked.",
                    "The outcome is not verified.",
                  ];
        const unit =
          report.kind === "ACCESS_HELP"
            ? "ACCESS"
            : report.kind === "CARD_NO_START"
              ? "REMEDY"
              : "REPORT";
        await client.query(
          `SELECT byrdview.file_customer_report(
             $1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21
           )`,
          [
            situationId,
            locationId,
            foundProblem.id,
            key,
            report.kind,
            report.machineId ?? "store",
            title,
            said ? `${report.text} ${said}` : report.text,
            JSON.stringify(steps),
            route,
            foundMachine?.id ?? null,
            foundMachine?.name ?? null,
            token,
            opened,
            visitorId,
            unit,
            report.text,
            report.kind === "CARD_NO_START" ? "PENDING" : "NONE",
            visitOpening(
              report.kind,
              foundMachine?.name ?? placeName,
              policy?.credit_limit_cents ?? null,
            ),
            visitOpening(
              report.kind,
              placeName,
              policy?.credit_limit_cents ?? null,
            ),
            told,
          ],
        );
        const rank = priorityFor(report.kind);
        await rememberCustomer(client, situationId, visitorId);
        if (rank === "P0" || rank === "P1") {
          await recordLadder(client, {
            locationId,
            situationId,
            title,
            priority: rank,
          });
          await recordPacket(client, {
            locationId,
            situationId,
            title,
            text: report.text,
          });
        }
        await recordSimulation(client, locationId, "text", "customer-report");
        if (report.kind === "CARD_NO_START") {
          await recordSimulation(client, locationId, "cards", "card-report");
        }
        if (
          report.kind === "WILL_NOT_START" ||
          report.kind === "CARD_NO_START"
        ) {
          await recordSimulation(client, locationId, "machines", "customer-report");
        }
        await repeatTaughtHandling(client, {
          locationId,
          situationId,
          kind: report.kind,
          machineId: foundMachine?.id ?? null,
          at: new Date(opened.getTime() + 3),
        });
        if (
          foundMachine &&
          (report.kind === "WILL_NOT_START" ||
            report.kind === "CARD_NO_START")
        ) {
          await recordMachineSignal(client, {
            locationId,
            machineId: foundMachine.id,
            kind: report.kind === "WILL_NOT_START" ? "DOWN" : "FAULT",
            source: "CUSTOMER",
            detail: "A customer reported this machine. Nothing is verified.",
          });
        }
        await reviewVgm(client, locationId);
        return { created: true, path: `/talk/${token}`, locationId };
      });
      if (!result) return null;
      await publish(result.locationId, result.path.split("/").pop());
      return { created: result.created, path: result.path };
    },

    async listFollow(locationId: string) {
      const rows = await pool.query<{
        id: string;
        situation_id: string;
        kind: FollowKind;
        body: string;
        actor: FollowActor;
        created_at: Date;
      }>(
        `SELECT id, situation_id, kind, body, actor, created_at
           FROM byrdview.follow_through
          WHERE location_id = $1
          ORDER BY created_at DESC
          LIMIT 200`,
        [locationId],
      );
      return rows.rows.map((row) => ({
        id: row.id,
        situationId: row.situation_id,
        kind: row.kind,
        body: row.body,
        actor: row.actor,
        at: row.created_at.toISOString(),
      }));
    },

    async addFollow(
      locationId: string,
      actor: FollowActor,
      situationId: string,
      kind: FollowKind,
      body: string,
      customerMessage?: string,
    ) {
      assertSituationId(situationId);
      const stored =
        kind === "ACKNOWLEDGED"
          ? ACK_LINE
          :         kind === "AUTHORIZED"
          ? body === LOOK_LINE || body === CREDIT_LINE || body === SERVICE_LINE
            ? body
            : AUTHORIZE_LINE
            : kind === "DECLINED"
              ? DECLINE_LINE
              : body;
      const saved = await tx(async (client) => {
        await lockLocation(client, locationId);
        const situation = await client.query<{
          id: string;
          kind: string;
          route: string;
          status: string;
          machine_id: string | null;
          customer_token: string | null;
        }>(
          `SELECT id, kind, route, status, machine_id, customer_token FROM byrdview.situation
            WHERE id = $1 AND location_id = $2`,
          [situationId, locationId],
        );
        const current = situation.rows[0];
        if (!current) throw new StoreError("UNKNOWN_SITUATION");
        if (kind === "AUTHORIZED") {
          const gate = await gateApproval(client, locationId, situationId);
          if (gate !== "OK") throw new StoreError(gate);
        }
        if (
          (kind === "AUTHORIZED" || kind === "DECLINED") &&
          (current.route !== "OWNER" || current.status !== "OPEN")
        )
          throw new StoreError("BAD_SETTINGS");
        if (kind === "REFUND_REQUESTED" && current.kind !== "CARD_NO_START")
          throw new StoreError("NOT_ELIGIBLE");
        if (kind === "REFUND_REQUESTED") {
          const refundId = randomUUID();
          const refundAt = new Date();
          const refund = await client.query<{
            id: string;
            duplicate: boolean;
            body: string;
            actor: FollowActor;
            created_at: Date;
          }>(
            `SELECT id, duplicate, body, actor, created_at
               FROM byrdview.request_refund($1,$2,$3,$4,$5,$6,$7)`,
            [
              refundId,
              locationId,
              situationId,
              stored,
              actor,
              refundAt,
              customerMessage ?? stored,
            ],
          );
          const recorded = refund.rows[0];
          if (recorded && !recorded.duplicate) {
            await recordSimulation(client, locationId, "payments", "refund");
            // A refund request always needs a person's approval, so it goes to
            // the owner's desk. Until then nobody can record it as submitted.
            if (current.route !== "OWNER") {
              await client.query(
                `UPDATE byrdview.situation
                    SET route = 'OWNER', steps = $2::jsonb
                  WHERE id = $1 AND status = 'OPEN'`,
                [
                  situationId,
                  JSON.stringify([
                    "Customer Service recorded a refund request on this report.",
                    "The owner has to approve it before anyone records it as submitted.",
                    "No money has been sent. The charge is not verified.",
                  ]),
                ],
              );
              await queueOutbox(client, {
                locationId,
                channel: "TEXT",
                audience: "OWNER",
                to: "The owner",
                kind: "OWNER_NOTICE",
                body: "A refund request is waiting for your approval. No money has been sent. This text was not sent.",
              });
            }
          }
          if (!recorded) throw new StoreError("NOT_ELIGIBLE");
          if (!recorded.duplicate) {
            await teachHandling(client, {
              locationId,
              kind: current.kind,
              machineId: current.machine_id,
              handling: "REFUND_REQUEST",
              taughtBy: actor === "OWNER" ? "OWNER" : "CUSTOMER_SERVICE",
            });
          }
          return {
            id: recorded.id,
            situationId,
            kind,
            body: recorded.body,
            actor: recorded.actor,
            at: recorded.created_at.toISOString(),
            token: current.customer_token,
            duplicate: recorded.duplicate,
          };
        }
        const id = randomUUID();
        const at = new Date();
        await client.query(
          `INSERT INTO byrdview.follow_through
            (id, location_id, situation_id, kind, body, actor, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [id, locationId, situationId, kind, stored, actor, at],
        );
        await audit(client, locationId, actor, "follow_through", {
          situationId,
          kind,
          verified: false,
          refundPosted: false,
        });
        if (
          (actor === "OWNER" || actor === "CUSTOMER_SERVICE") &&
          kind === "ACKNOWLEDGED"
        ) {
          await client.query(
            `UPDATE byrdview.ladder_notice
                SET stopped = true
              WHERE situation_id = $1 AND location_id = $2`,
            [situationId, locationId],
          );
          await teachHandling(client, {
            locationId,
            kind: current.kind,
            machineId: current.machine_id,
            handling: "SEEN",
            taughtBy: actor,
          });
        }
        if (kind === "AUTHORIZED") {
          await writeAuthorization(client, locationId, situationId, stored);
        }
        // Keep the next step true for the customer once the owner has
        // answered a refund request.
        if (
          (kind === "AUTHORIZED" && stored === CREDIT_LINE) ||
          kind === "DECLINED"
        ) {
          const asked = await client.query(
            `SELECT 1 FROM byrdview.follow_through
              WHERE situation_id = $1 AND kind = 'REFUND_REQUESTED'
              LIMIT 1`,
            [situationId],
          );
          if (asked.rows.length > 0)
            await setRefundSteps(
              client,
              situationId,
              kind === "AUTHORIZED"
                ? [
                    "The owner approved the refund request.",
                    "Customer Service still has to record it as submitted.",
                    "No money has been sent. The charge is not verified.",
                  ]
                : [
                    "The owner did not approve the refund request.",
                    "The report stays open.",
                    "No money has been sent. The charge is not verified.",
                  ],
            );
        }
        return {
          id,
          situationId,
          kind,
          body: stored,
          actor,
          at: at.toISOString(),
          token: current.customer_token,
          duplicate: false,
        };
      });
      await publish(locationId, saved.token);
      return saved;
    },

    /**
     * Service desk asked the door for an ACCESS_HELP report. Calls `unlockDoor`
     * only after the report qualifies and the owner has allowed the Virtual GM to act.
     * Never claims the lock moved.
     */
    async doorRequestForReport(
      locationId: string,
      situationId: string,
      unlockDoor: () => Promise<{
        outcome: "ACCEPTED" | "REFUSED" | "OFF" | "NOT_SENT";
        detail: string;
      }>,
    ) {
      const found = await pool.query<{ kind: string }>(
        `SELECT kind FROM byrdview.situation
          WHERE id = $1 AND location_id = $2 AND status = 'OPEN'`,
        [situationId, locationId],
      );
      const kind = found.rows[0]?.kind;
      if (kind !== "ACCESS_HELP") return null;
      const decisions = await this.readDecisions(locationId);
      if (!decisions.vgmMayAct) {
        return {
          entry: true as const,
          state: "UNKNOWN" as const,
          reason:
            "This customer could not get in. A refund does not apply. Turn on “Let the Virtual GM act” on Decisions, then check the door again. The lock has not moved.",
          detail: "",
        };
      }
      const unlock = await unlockDoor();
      const detail = plainLine(unlock.detail, 240) || unlock.detail.slice(0, 240);
      const reason =
        unlock.outcome === "ACCEPTED"
          ? `The Virtual GM requested the door because you allowed it. ${detail} No person was verified, and no refund applies.`
          : unlock.outcome === "REFUSED"
            ? `The Virtual GM requested the door because you allowed it. ${detail} No refund applies.`
            : unlock.outcome === "OFF"
              ? "The Virtual GM requested the door because you allowed it. Rhombus door unlock is not configured. The lock did not move. No person was verified, and no refund applies."
              : `The Virtual GM requested the door because you allowed it. ${detail} No refund applies.`;
      await this.addFollow(
        locationId,
        "VIRTUAL_GM",
        situationId,
        "NOTE",
        reason,
      );
      await pool.query(
        `INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
         VALUES ($1, $2, 'CUSTOMER_SERVICE', $3, now())`,
        [
          randomUUID(),
          situationId,
          unlock.outcome === "ACCEPTED"
            ? "Rhombus accepted the unlock command. That is not proof the lock moved. No text was sent."
            : "The door request was recorded. The lock did not move. No text was sent.",
        ],
      );
      await audit(pool, locationId, "VIRTUAL_GM", "door_request", {
        situationId,
        unlock: unlock.outcome,
        lockMoved: false,
        verified: false,
      });
      await publish(locationId);
      return {
        entry: true as const,
        state: "UNKNOWN" as const,
        reason,
        detail,
        unlock: unlock.outcome,
        lockMoved: false as const,
      };
    },

    async callMock(locationId: string, source: Source) {
      if (source === "payments") throw new StoreError("NOT_ELIGIBLE");
      const call = MOCK_CALLS[source];
      const result = await tx(async (client) => {
        await lockLocation(client, locationId);
        const recorded = await recordSimulation(
          client,
          locationId,
          source,
          call.action,
          call.result,
        );
        // A person asked this mock. That is what lets the Virtual GM raise
        // "the providers answered".
        await audit(client, locationId, "OWNER", "mock_call", {
          source,
          result: recorded.result,
          lockMoved: false,
          moneySent: false,
        });
        await reviewVgm(client, locationId);
        return recorded;
      });
      await publish(locationId);
      return result;
    },

    /** State of the simulated store for the Integrations page. */
    async mockWorld(locationId: string) {
      const row = await pool.query<{
        mock_world: boolean;
        mock_started_at: Date | null;
        mock_cursor: Date | null;
        mock_skew_minutes: number;
      }>(
        `SELECT mock_world, mock_started_at, mock_cursor, mock_skew_minutes
           FROM byrdview.location WHERE id = $1`,
        [locationId],
      );
      const world = row.rows[0];
      const signals = await pool.query<{ n: number; last: Date | null }>(
        `SELECT count(*)::int AS n, max(observed_at) AS last
           FROM byrdview.machine_signal
          WHERE location_id = $1 AND source = 'SIMULATED'`,
        [locationId],
      );
      const incidents = await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM byrdview.audit
          WHERE location_id = $1 AND action = 'mock_world_event'`,
        [locationId],
      );
      const state = {
        on: world?.mock_world === true,
        signals: signals.rows[0]?.n ?? 0,
        incidents: incidents.rows[0]?.n ?? 0,
        lastAt: signals.rows[0]?.last?.toISOString() ?? null,
      };
      return {
        ...state,
        startedAt: world?.mock_started_at?.toISOString() ?? null,
        playedUntil: world?.mock_cursor?.toISOString() ?? null,
        aheadHours: Math.round((world?.mock_skew_minutes ?? 0) / 60),
        line: worldLine(state),
        real: false as const,
      };
    },

    /** Turn the simulated store on or off. Turning it on plays two weeks of history. */
    async setMockWorld(locationId: string, on: boolean) {
      await tx(async (client) => {
        await lockLocation(client, locationId);
        if (on) {
          await client.query(
            `UPDATE byrdview.location
                SET mock_world = true,
                    mock_seed = COALESCE(mock_seed, $2),
                    mock_started_at = COALESCE(mock_started_at, now() - make_interval(days => $3)),
                    mock_cursor = COALESCE(mock_cursor, now() - make_interval(days => $3))
              WHERE id = $1`,
            [locationId, randomInt(1, 2_000_000_000), HISTORY_DAYS],
          );
        } else {
          await client.query(
            `UPDATE byrdview.location SET mock_world = false WHERE id = $1`,
            [locationId],
          );
        }
        await audit(client, locationId, "OWNER", "mock_world_switch", { on });
      });
      if (on) await this.playWorld(locationId);
      await publish(locationId);
      return this.mockWorld(locationId);
    },

    /** Play the next hours of the script now, for a walk-through. */
    async advanceMockWorld(locationId: string, hours: number) {
      if (!Number.isInteger(hours) || hours < 1 || hours > 72)
        throw new StoreError("BAD_SETTINGS");
      const moved = await pool.query(
        `UPDATE byrdview.location
            SET mock_skew_minutes = mock_skew_minutes + $2
          WHERE id = $1 AND mock_world = true`,
        [locationId, hours * 60],
      );
      if (moved.rowCount === 0) throw new StoreError("NOT_ELIGIBLE");
      const played = await this.playWorld(locationId);
      return { ...(await this.mockWorld(locationId)), played };
    },

    /** Apply every scripted event that is due for one store. */
    async playWorld(locationId: string) {
      const played = await tx(async (client) => {
        const row = await client.query<{
          mock_world: boolean;
          mock_seed: number | null;
          mock_started_at: Date | null;
          mock_cursor: Date | null;
          mock_skew_minutes: number;
          mock_repaired_at: Date | null;
        }>(
          `SELECT mock_world, mock_seed, mock_started_at, mock_cursor, mock_skew_minutes,
                  mock_repaired_at
             FROM byrdview.location WHERE id = $1 FOR UPDATE`,
          [locationId],
        );
        const world = row.rows[0];
        if (
          !world?.mock_world ||
          world.mock_seed === null ||
          !world.mock_started_at ||
          !world.mock_cursor
        )
          return null;
        const real = Date.now();
        const now = real + world.mock_skew_minutes * 60 * 1000;
        const machines = await client.query<{ id: string; name: string }>(
          `SELECT id, name FROM byrdview.machine
            WHERE location_id = $1 AND retired_at IS NULL ORDER BY id`,
          [locationId],
        );
        const due = eventsBetween({
          seed: world.mock_seed,
          startedAt: world.mock_started_at.getTime(),
          from: world.mock_cursor.getTime(),
          to: now,
          machines: machines.rows,
          repairedAt: world.mock_repaired_at?.getTime() ?? null,
          // A store with no machine has no failing machine; "" matches none.
          weakId: (await pinnedWeak(client, locationId, world.mock_seed)) ?? "",
        });
        const batch = due.slice(0, 400);
        const last = batch[batch.length - 1];
        const until = due.length > batch.length && last ? last.at : now;
        let signals = 0;
        let incidents = 0;
        for (const event of batch) {
          if (event.type === "SIGNAL") {
            await recordMachineSignal(client, {
              locationId,
              machineId: event.machineId,
              kind: event.kind,
              source: "SIMULATED",
              detail: event.detail,
              at: new Date(Math.min(event.at, real)),
            });
            signals += 1;
            continue;
          }
          // Scripted events older than a day stay history. They do not open work now.
          if (now - event.at > DAY_MS) continue;
          try {
            const result = await acceptInTransaction(client, locationId, {
              source: event.source,
              kind: event.kind,
              subject: event.subject,
            });
            if (!result.created) continue;
            incidents += 1;
            if (result.situation)
              await client.query(
                `UPDATE byrdview.situation
                    SET reason = 'Simulated event. ' || reason
                  WHERE id = $1 AND reason NOT LIKE 'Simulated event.%'`,
                [result.situation.id],
              );
            if (result.notice)
              await client.query(
                `UPDATE byrdview.notice
                    SET reason = 'Simulated event. ' || reason
                  WHERE id = $1 AND reason NOT LIKE 'Simulated event.%'`,
                [result.notice.id],
              );
            await audit(client, locationId, "SIMULATOR", "mock_world_event", {
              kind: event.kind,
              subject: event.subject,
              detail: event.detail,
              real: false,
            });
          } catch (error) {
            // A store that removed this problem or machine simply skips the event.
            if (!(error instanceof StoreError)) throw error;
          }
        }
        await client.query(
          `UPDATE byrdview.location SET mock_cursor = $2 WHERE id = $1`,
          [locationId, new Date(until)],
        );
        let proposals = 0;
        if (signals > 0 || incidents > 0) {
          if (signals > 0)
            await recordSimulation(client, locationId, "machines", "telemetry");
          proposals = await reviewVgm(client, locationId);
          await client.query(
            `UPDATE byrdview.location SET vgm_reviewed_at = now() WHERE id = $1`,
            [locationId],
          );
        }
        return { signals, incidents, proposals };
      });
      if (played && (played.signals > 0 || played.incidents > 0))
        await publish(locationId);
      return played;
    },

    /**
     * The clock's work: play simulated stores, and let the Virtual GM review
     * stores with open work even when nobody has a page open.
     */
    async tick() {
      const worlds = await pool.query<{ id: string }>(
        `SELECT id FROM byrdview.location
          WHERE mock_world = true
            AND (mock_cursor IS NULL
                 OR mock_cursor < now() + make_interval(mins => mock_skew_minutes)
                                  - interval '1 minute')
          LIMIT 50`,
      );
      for (const world of worlds.rows) await this.playWorld(world.id);
      const due = await pool.query<{ id: string }>(
        `SELECT l.id FROM byrdview.location l
          WHERE (l.vgm_reviewed_at IS NULL
                 OR l.vgm_reviewed_at < now() - interval '15 minutes')
            AND EXISTS (
              SELECT 1 FROM byrdview.situation s
               WHERE s.location_id = l.id AND s.status = 'OPEN'
            )
          ORDER BY l.vgm_reviewed_at NULLS FIRST
          LIMIT 25`,
      );
      let reviewed = 0;
      for (const place of due.rows) {
        const changed = await tx(async (client) => {
          await lockLocation(client, place.id);
          const overdue = await stampOverdue(client, place.id);
          const before = await client.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM byrdview.follow_through
              WHERE location_id = $1`,
            [place.id],
          );
          // The review also judges the evidence on work marked done.
          const proposals = await reviewVgm(client, place.id);
          const after = await client.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM byrdview.follow_through
              WHERE location_id = $1`,
            [place.id],
          );
          await client.query(
            `UPDATE byrdview.location SET vgm_reviewed_at = now() WHERE id = $1`,
            [place.id],
          );
          return (
            overdue > 0 ||
            proposals > 0 ||
            (after.rows[0]?.n ?? 0) !== (before.rows[0]?.n ?? 0)
          );
        });
        reviewed += 1;
        if (changed) await publish(place.id);
      }
      // The daily brief: once per store per local day, from 7 in the morning.
      let briefs = 0;
      try {
        const waiting = await pool.query<{ id: string }>(
          `SELECT l.id FROM byrdview.location l
            WHERE extract(hour FROM now() AT TIME ZONE l.timezone) >= 7
              AND NOT EXISTS (
                SELECT 1 FROM byrdview.daily_brief b
                 WHERE b.location_id = l.id
                   AND b.brief_day = (now() AT TIME ZONE l.timezone)::date
              )
            ORDER BY l.id
            LIMIT 25`,
        );
        for (const place of waiting.rows) {
          if (await this.writeBrief(place.id, false)) briefs += 1;
        }
      } catch (error) {
        console.error(
          "Daily brief",
          error instanceof Error ? error.message : error,
        );
      }
      return { worlds: worlds.rows.length, reviewed, briefs };
    },

    /** Assign the work on a report. `to` is an email, "OWNER", or empty for the Decisions choice. */
    async assignWork(locationId: string, situationId: string, to?: string) {
      assertSituationId(situationId);
      const saved = await tx(async (client) => {
        await lockLocation(client, locationId);
        return assignInTransaction(
          client,
          locationId,
          situationId,
          "OWNER",
          to && to.length > 0 ? to : undefined,
        );
      });
      await publish(locationId);
      return { ...saved, sent: false as const };
    },

    /** The assignee, or the owner, accepts. Accepting is not a repair. */
    async acceptWork(locationId: string, situationId: string, who: WorkPerson) {
      assertSituationId(situationId);
      const saved = await tx(async (client) => {
        await lockLocation(client, locationId);
        const order = await client.query<{
          assigned_to: string | null;
          assigned_principal: string | null;
          accepted_at: Date | null;
          done_at: Date | null;
        }>(
          `SELECT w.assigned_to, w.assigned_principal::text AS assigned_principal,
                  w.accepted_at, w.done_at
             FROM byrdview.work_order w
             JOIN byrdview.situation s ON s.id = w.situation_id
            WHERE w.situation_id = $1 AND w.location_id = $2 AND s.status = 'OPEN'
            FOR UPDATE OF w`,
          [situationId, locationId],
        );
        const current = order.rows[0];
        if (!current || !current.assigned_to) throw new StoreError("NOT_ELIGIBLE");
        if (
          who.accountKind !== "OPERATOR" &&
          current.assigned_principal !== who.principalId
        )
          throw new StoreError("NOT_ELIGIBLE");
        const label = await personLabel(client, locationId, who);
        if (current.accepted_at)
          return { accepted: true as const, duplicate: true as const, by: label };
        await client.query(
          `UPDATE byrdview.work_order
              SET accepted_at = now(), accepted_by = $2
            WHERE situation_id = $1`,
          [situationId, label],
        );
        await followNote(
          client,
          locationId,
          situationId,
          who.accountKind === "OPERATOR" ? "OWNER" : "VIRTUAL_GM",
          `${label === "the owner" ? "The owner" : label} accepted this work. Accepting is not a completed repair.`,
        );
        await audit(client, locationId, "OWNER", "work_accepted", {
          situationId,
          by: who.accountKind,
          verified: false,
        });
        return { accepted: true as const, duplicate: false as const, by: label };
      });
      await publish(locationId);
      return saved;
    },

    /** The assignee says the work is done, or that they could not fix it. A claim, not proof. */
    async reportWork(
      locationId: string,
      situationId: string,
      who: WorkPerson,
      outcome: "DONE" | "COULD_NOT_FIX",
      rawNote: unknown,
    ) {
      assertSituationId(situationId);
      const note =
        typeof rawNote === "string"
          ? rawNote.replace(/\s+/g, " ").trim().slice(0, 200)
          : "";
      const saved = await tx(async (client) => {
        await lockLocation(client, locationId);
        const order = await client.query<{
          assigned_principal: string | null;
          accepted_at: Date | null;
          outcome: string | null;
          machine_id: string | null;
          title: string;
        }>(
          `SELECT w.assigned_principal::text AS assigned_principal, w.accepted_at,
                  w.outcome, s.machine_id, s.title
             FROM byrdview.work_order w
             JOIN byrdview.situation s ON s.id = w.situation_id
            WHERE w.situation_id = $1 AND w.location_id = $2 AND s.status = 'OPEN'
            FOR UPDATE OF w`,
          [situationId, locationId],
        );
        const current = order.rows[0];
        if (!current || !current.accepted_at || current.outcome)
          throw new StoreError("NOT_ELIGIBLE");
        if (
          who.accountKind !== "OPERATOR" &&
          current.assigned_principal !== who.principalId
        )
          throw new StoreError("NOT_ELIGIBLE");
        const label = await personLabel(client, locationId, who);
        const name = label === "the owner" ? "The owner" : label;
        const actor = who.accountKind === "OPERATOR" ? "OWNER" : "VIRTUAL_GM";
        const said = note ? ` They wrote: ${note}.` : "";
        if (outcome === "COULD_NOT_FIX") {
          await client.query(
            `UPDATE byrdview.work_order
                SET done_at = now(), done_by = $2, done_note = $3,
                    outcome = 'COULD_NOT_FIX', evidence_state = 'NONE',
                    escalated_at = now()
              WHERE situation_id = $1`,
            [situationId, label, note || null],
          );
          await followNote(
            client,
            locationId,
            situationId,
            actor,
            `${name} could not fix this.${said} It is back with the owner. Nothing is verified.`,
          );
          await queueOutbox(client, {
            locationId,
            channel: "TEXT",
            audience: "OWNER",
            to: "The owner",
            kind: "OWNER_NOTICE",
            body: `${name} could not fix: ${current.title}. It is back with you. This text was not sent.`,
          });
        } else {
          const machine = current.machine_id !== null;
          const waitingLine = machine
            ? "The Virtual GM is waiting for machine evidence. No new report is not proof."
            : "No provider can witness this. A person records the check.";
          await client.query(
            `UPDATE byrdview.work_order
                SET done_at = now(), done_by = $2, done_note = $3,
                    outcome = 'DONE_CLAIMED', evidence_state = $4,
                    evidence_note = $5, evidence_at = now()
              WHERE situation_id = $1`,
            [
              situationId,
              label,
              note || null,
              machine ? "WAITING" : "NONE",
              waitingLine,
            ],
          );
          await followNote(
            client,
            locationId,
            situationId,
            actor,
            `${name} marked this work done.${said} That is a claim, not a verified repair. ${waitingLine}`,
          );
          if (current.machine_id) {
            // In the simulated store the script stops failing this machine.
            const world = await client.query<{
              mock_world: boolean;
              mock_seed: number | null;
              mock_skew_minutes: number;
            }>(
              `SELECT mock_world, mock_seed, mock_skew_minutes
                 FROM byrdview.location WHERE id = $1`,
              [locationId],
            );
            const state = world.rows[0];
            if (state?.mock_world && state.mock_seed !== null) {
              const weakId = await pinnedWeak(
                client,
                locationId,
                state.mock_seed,
              );
              if (weakId !== null && weakId === current.machine_id) {
                await client.query(
                  `UPDATE byrdview.location
                      SET mock_repaired_at = now() + make_interval(mins => $2)
                    WHERE id = $1`,
                  [locationId, state.mock_skew_minutes],
                );
                await followNote(
                  client,
                  locationId,
                  situationId,
                  "VIRTUAL_GM",
                  "Simulated store: from now on the script reports cycles on this machine, not faults. No real machine was serviced.",
                );
              }
            }
          }
        }
        await audit(client, locationId, "OWNER", "work_reported", {
          situationId,
          outcome,
          by: who.accountKind,
          verified: false,
        });
        return {
          outcome,
          by: label,
          verified: false as const,
        };
      });
      await publish(locationId);
      return saved;
    },

    /** Ask the Virtual GM to judge the evidence now. */
    async checkWork(locationId: string) {
      const changed = await tx(async (client) => {
        await lockLocation(client, locationId);
        const overdue = await stampOverdue(client, locationId);
        return overdue + (await checkEvidence(client, locationId));
      });
      if (changed > 0) await publish(locationId);
      return { changed, verified: false as const };
    },

    /** Write today's brief. Once a day on the clock, or again when the owner asks. */
    async writeBrief(locationId: string, again: boolean) {
      const written = await tx(async (client) => {
        await lockLocation(client, locationId);
        const brief = composeBrief(await gatherBrief(client, locationId));
        const existing = await client.query(
          `SELECT 1 FROM byrdview.daily_brief
            WHERE location_id = $1 AND brief_day = $2::date`,
          [locationId, brief.day],
        );
        const first = existing.rowCount === 0;
        if (!first && !again) return null;
        await client.query(
          `INSERT INTO byrdview.daily_brief (id, location_id, brief_day, body)
           VALUES ($1, $2, $3::date, $4::jsonb)
           ON CONFLICT (location_id, brief_day)
           DO UPDATE SET body = EXCLUDED.body, created_at = now()`,
          [randomUUID(), locationId, brief.day, JSON.stringify(brief)],
        );
        if (first)
          await queueOutbox(client, {
            locationId,
            channel: "TEXT",
            audience: "OWNER",
            to: "The owner",
            kind: "DAILY_BRIEF",
            body: briefLine(brief),
          });
        await audit(client, locationId, "VIRTUAL_GM", "brief_written", {
          day: brief.day,
          needsYou: brief.needsYou.length,
          sent: false,
        });
        return brief;
      });
      if (written) await publish(locationId);
      return written;
    },

    /** The latest brief on record, or null when none was written. */
    async readBrief(locationId: string) {
      const row = await pool.query<{ body: Brief; created_at: Date }>(
        `SELECT body, created_at FROM byrdview.daily_brief
          WHERE location_id = $1
          ORDER BY brief_day DESC LIMIT 1`,
        [locationId],
      );
      const latest = row.rows[0];
      if (!latest) return { brief: null, writtenAt: null, sent: false as const };
      return {
        brief: latest.body,
        writtenAt: latest.created_at.toISOString(),
        sent: false as const,
      };
    },

    /** The Virtual GM's answer to Customer Service, from the record. */
    async answerService(locationId: string, situationId: string) {
      assertSituationId(situationId);
      const answered = await tx(async (client) => {
        await lockLocation(client, locationId);
        const found = await client.query<{
          kind: string;
          machine_id: string | null;
          machine_name: string | null;
          visitor_id: string | null;
          credit_limit_cents: number | null;
        }>(
          `SELECT s.kind, s.machine_id, s.machine_name, s.visitor_id, l.credit_limit_cents
             FROM byrdview.situation s
             JOIN byrdview.location l ON l.id = s.location_id
            WHERE s.id = $1 AND s.location_id = $2 AND s.status = 'OPEN'`,
          [situationId, locationId],
        );
        const current = found.rows[0];
        if (!current) throw new StoreError("UNKNOWN_SITUATION");
        const machine = await client.query<{ faults: number; simulated: boolean }>(
          `SELECT count(*) FILTER (WHERE kind IN ('DOWN', 'FAULT'))::int AS faults,
                  COALESCE(bool_or(source = 'SIMULATED'), false) AS simulated
             FROM byrdview.machine_signal
            WHERE location_id = $1 AND machine_id = $2
              AND observed_at > now() - interval '7 days'`,
          [locationId, current.machine_id],
        );
        const customer = await client.query<{ reports: number; refunds: number }>(
          `SELECT count(DISTINCT s.id)::int AS reports,
                  count(f.id)::int AS refunds
             FROM byrdview.situation s
             LEFT JOIN byrdview.follow_through f
               ON f.situation_id = s.id AND f.kind = 'REFUND_REQUESTED'
            WHERE s.location_id = $1
              AND s.visitor_id = $2
              AND s.opened_at > now() - interval '30 days'`,
          [locationId, current.visitor_id],
        );
        const here = await client.query(
          `SELECT 1 FROM byrdview.follow_through
            WHERE situation_id = $1 AND kind = 'REFUND_REQUESTED' LIMIT 1`,
          [situationId],
        );
        const order = await client.query<{
          assigned_to: string | null;
          accepted_at: Date | null;
          done_at: Date | null;
          evidence_state: "NONE" | "WAITING" | "PASSED" | "FAILED";
        }>(
          `SELECT assigned_to, accepted_at, done_at, evidence_state
             FROM byrdview.work_order WHERE situation_id = $1`,
          [situationId],
        );
        const work = order.rows[0];
        const result = answerQuestion({
          kind: current.kind,
          machineName: current.machine_name,
          machineFaults7d: machine.rows[0]?.faults ?? 0,
          machineSimulated: machine.rows[0]?.simulated === true,
          customerReports30d: current.visitor_id
            ? (customer.rows[0]?.reports ?? 0)
            : 0,
          customerRefundRequests30d: current.visitor_id
            ? (customer.rows[0]?.refunds ?? 0)
            : 0,
          refundRequestedHere: (here.rowCount ?? 0) > 0,
          ceilingCents: current.credit_limit_cents,
          work:
            work && work.assigned_to
              ? {
                  assignedTo: work.assigned_to,
                  accepted: work.accepted_at !== null,
                  done: work.done_at !== null,
                  evidence: work.evidence_state,
                }
              : null,
        });
        const line = clip(`Answer to Customer Service: ${result.answer}`);
        const last = await client.query<{ body: string }>(
          `SELECT body FROM byrdview.follow_through
            WHERE situation_id = $1 AND actor = 'VIRTUAL_GM'
            ORDER BY created_at DESC LIMIT 1`,
          [situationId],
        );
        // The same answer twice is one line on the report, not two.
        if (last.rows[0]?.body !== line)
          await followNote(client, locationId, situationId, "VIRTUAL_GM", line);
        await audit(client, locationId, "VIRTUAL_GM", "vgm_answered", {
          situationId,
          recommend: result.recommend,
          refundPosted: false,
          verified: false,
        });
        return result;
      });
      await publish(locationId);
      return answered;
    },

    /** Texts and emails that would have gone out. None was sent. */
    /** Every machine at this store, in service and retired, for the owner. */
    async listMachines(locationId: string) {
      const rows = await pool.query<{
        id: string;
        name: string;
        kind: MachineKind;
        status: Machine["status"];
        retired_at: Date | null;
        retired_reason: string | null;
        open_work: number;
        faults_7d: number;
        latest_kind: string | null;
        latest_source: string | null;
        latest_at: Date | null;
      }>(
        `SELECT m.id, m.name, m.kind, m.status, m.retired_at, m.retired_reason,
                (SELECT count(*)::int FROM byrdview.situation s
                  WHERE s.location_id = m.location_id
                    AND s.machine_id = m.id AND s.status = 'OPEN') AS open_work,
                (SELECT count(*)::int FROM byrdview.machine_signal g
                  WHERE g.location_id = m.location_id AND g.machine_id = m.id
                    AND g.kind IN ('DOWN', 'FAULT')
                    AND g.observed_at > now() - interval '7 days') AS faults_7d,
                latest.kind AS latest_kind, latest.source AS latest_source,
                latest.observed_at AS latest_at
           FROM byrdview.machine m
           LEFT JOIN LATERAL (
             SELECT g.kind, g.source, g.observed_at FROM byrdview.machine_signal g
              WHERE g.location_id = m.location_id AND g.machine_id = m.id
              ORDER BY g.observed_at DESC LIMIT 1
           ) latest ON true
          WHERE m.location_id = $1
          ORDER BY m.kind DESC, m.id`,
        [locationId],
      );
      const view = (row: (typeof rows.rows)[number]) => ({
        id: row.id,
        name: row.name,
        kind: row.kind,
        status: row.status,
        openWork: row.open_work,
        faults7d: row.faults_7d,
        latestSignal: row.latest_at
          ? {
              kind: row.latest_kind,
              simulated: row.latest_source === "SIMULATED",
              at: row.latest_at.toISOString(),
            }
          : null,
        retiredAt: row.retired_at?.toISOString() ?? null,
        retiredReason: row.retired_reason,
      });
      return {
        machines: rows.rows.filter((row) => !row.retired_at).map(view),
        retired: rows.rows.filter((row) => row.retired_at).map(view),
        connected: false as const,
        limit: MAX_MACHINES,
      };
    },

    async addMachine(locationId: string, input: Record<string, unknown>) {
      const name = normalizeName(input.name);
      const kind = input.kind;
      if (!name || (kind !== "WASHER" && kind !== "DRYER"))
        throw new StoreError("BAD_SETTINGS");
      const added = await tx(async (client) => {
        await lockLocation(client, locationId);
        const all = await client.query<{
          id: string;
          name: string;
          retired: boolean;
        }>(
          `SELECT id, name, retired_at IS NOT NULL AS retired
             FROM byrdview.machine WHERE location_id = $1`,
          [locationId],
        );
        const active = all.rows.filter((row) => !row.retired);
        if (active.length >= MAX_MACHINES) throw new StoreError("TOO_MANY");
        if (active.some((row) => row.name.toLowerCase() === name.toLowerCase()))
          throw new StoreError("NAME_IN_USE");
        const id = nextMachineId(
          kind,
          all.rows.map((row) => row.id),
        );
        await client.query(
          `INSERT INTO byrdview.machine (location_id, id, name, kind, status, added_at)
           VALUES ($1, $2, $3, $4, 'AVAILABLE', now())`,
          [locationId, id, name, kind],
        );
        await audit(client, locationId, "OWNER", "machine_added", {
          machineId: id,
          name,
          kind,
          connected: false,
        });
        return { id, name, kind, status: "AVAILABLE" as const };
      });
      await publish(locationId);
      return { machine: added, connected: false as const };
    },

    async retypeMachine(locationId: string, machineId: string, kind: unknown) {
      if (kind !== "WASHER" && kind !== "DRYER")
        throw new StoreError("BAD_SETTINGS");
      await tx(async (client) => {
        await lockLocation(client, locationId);
        const changed = await client.query(
          `UPDATE byrdview.machine SET kind = $3
            WHERE location_id = $1 AND id = $2 AND retired_at IS NULL
            RETURNING id`,
          [locationId, machineId, kind],
        );
        if (changed.rowCount === 0) throw new StoreError("UNKNOWN_MACHINE");
        await audit(client, locationId, "OWNER", "machine_retyped", {
          machineId,
          kind,
        });
      });
      await publish(locationId);
      return { kind };
    },

    /**
     * The owner takes a machine out of service on this desk. The customer page
     * shows it as unavailable. No real machine is switched off, and this is not
     * recorded as a fault, so it does not count toward "failing more often".
     */
    async holdMachine(locationId: string, machineId: string, rawReason: unknown) {
      const reason = cleanReason(rawReason);
      if (!reason) throw new StoreError("BAD_SETTINGS");
      await tx(async (client) => {
        await lockLocation(client, locationId);
        const changed = await client.query(
          `UPDATE byrdview.machine SET status = 'UNAVAILABLE'
            WHERE location_id = $1 AND id = $2 AND retired_at IS NULL
            RETURNING id`,
          [locationId, machineId],
        );
        if (changed.rowCount === 0) throw new StoreError("UNKNOWN_MACHINE");
        await audit(client, locationId, "OWNER", "machine_held", {
          machineId,
          reason,
          switchedOff: false,
        });
      });
      await publish(locationId);
      return { status: "UNAVAILABLE" as const, switchedOff: false as const };
    },

    /**
     * Retire a machine. It leaves the customer page and the owner's floor, and
     * the script stops reporting on it. Its reports and signals are kept.
     */
    async retireMachine(
      locationId: string,
      machineId: string,
      rawReason: unknown,
    ) {
      const reason = cleanReason(rawReason);
      if (!reason) throw new StoreError("BAD_SETTINGS");
      await tx(async (client) => {
        await lockLocation(client, locationId);
        const found = await client.query<{ retired: boolean }>(
          `SELECT retired_at IS NOT NULL AS retired FROM byrdview.machine
            WHERE location_id = $1 AND id = $2
            FOR UPDATE`,
          [locationId, machineId],
        );
        const machine = found.rows[0];
        if (!machine || machine.retired) throw new StoreError("UNKNOWN_MACHINE");
        const open = await client.query(
          `SELECT 1 FROM byrdview.situation
            WHERE location_id = $1 AND machine_id = $2 AND status = 'OPEN'
            LIMIT 1`,
          [locationId, machineId],
        );
        // Open work on a machine must be closed by a person first, with a reason.
        if ((open.rowCount ?? 0) > 0) throw new StoreError("HAS_OPEN_WORK");
        const left = await client.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM byrdview.machine
            WHERE location_id = $1 AND retired_at IS NULL AND id <> $2`,
          [locationId, machineId],
        );
        // A store keeps at least one machine.
        if ((left.rows[0]?.n ?? 0) < 1) throw new StoreError("BAD_SETTINGS");
        await client.query(
          `UPDATE byrdview.machine
              SET retired_at = now(), retired_reason = $3, status = 'UNAVAILABLE'
            WHERE location_id = $1 AND id = $2`,
          [locationId, machineId, reason],
        );
        await client.query(
          `DELETE FROM byrdview.notice WHERE location_id = $1 AND subject = $2`,
          [locationId, machineId],
        );
        await audit(client, locationId, "OWNER", "machine_retired", {
          machineId,
          reason,
          historyKept: true,
        });
      });
      await publish(locationId);
      return { retired: true as const, historyKept: true as const };
    },

    /** Change which desks a person can open at this store. */
    async setDesks(locationId: string, rawEmail: string, rawDesks: unknown) {
      const email = normalizeEmail(rawEmail);
      const desks = chosenDesks(rawDesks);
      if (!email || desks.length === 0) throw new StoreError("BAD_ACCOUNT");
      await tx(async (client) => {
        const found = await client.query<{ principal_id: string | null }>(
          `SELECT principal_id::text AS principal_id FROM byrdview.staff_role
            WHERE location_id = $1 AND email = $2
            FOR UPDATE`,
          [locationId, email],
        );
        const principalId = found.rows[0]?.principal_id;
        if (!principalId) throw new StoreError("BAD_ACCOUNT");
        await client.query(
          `DELETE FROM byrdview.desk_grant
            WHERE location_id = $1 AND principal_id = $2`,
          [locationId, principalId],
        );
        for (const desk of desks)
          await client.query(
            `INSERT INTO byrdview.desk_grant (location_id, principal_id, desk)
             VALUES ($1, $2, $3)`,
            [locationId, principalId, desk],
          );
        // Work needs the Owner desk or the Virtual GM desk. Without either,
        // unfinished work assigned to this person goes back to the owner.
        if (!desks.includes("OWNER") && !desks.includes("MANAGER"))
          await returnWork(
            client,
            locationId,
            principalId,
            `${email} no longer has a desk that takes assigned work. This work is back with the owner. Nobody was sent.`,
          );
        await audit(client, locationId, "OWNER", "person_desks_changed", {
          email,
          desks,
        });
      });
      await publish(locationId);
      return { email, desks };
    },

    /** The audit trail for a date range, newest first, in plain language. */
    async listAudit(
      locationId: string,
      input: { from: string | null; to: string | null; who: string | null },
      limit = 300,
    ) {
      const place = await pool.query<{ today: string; timezone: string }>(
        `SELECT to_char(now() AT TIME ZONE timezone, 'YYYY-MM-DD') AS today, timezone
           FROM byrdview.location WHERE id = $1`,
        [locationId],
      );
      const store = place.rows[0];
      if (!store) throw new StoreError("UNKNOWN_SITUATION");
      const range = auditRange(input.from, input.to, store.today);
      if (!range) throw new StoreError("BAD_SETTINGS");
      const actors = [
        "OWNER",
        "VIRTUAL_GM",
        "CUSTOMER",
        "CUSTOMER_SERVICE",
        "MANAGER",
        "SIMULATOR",
        "SYSTEM",
      ];
      const who = input.who && actors.includes(input.who) ? input.who : null;
      if (input.who && !who) throw new StoreError("BAD_SETTINGS");
      const rows = await pool.query<{
        at: Date;
        actor: string;
        action: string;
        detail: Record<string, unknown> | null;
        subject: string | null;
      }>(
        `SELECT a.at, a.actor, a.action, a.detail, s.title AS subject
           FROM byrdview.audit a
           LEFT JOIN byrdview.situation s
             ON s.location_id = a.location_id
            AND s.id::text = a.detail->>'situationId'
          WHERE a.location_id = $1
            AND a.at >= ($2::date::timestamp AT TIME ZONE $4)
            AND a.at < (($3::date + 1)::timestamp AT TIME ZONE $4)
            AND ($5::text IS NULL OR a.actor = $5)
          ORDER BY a.at DESC, a.id
          LIMIT $6`,
        [locationId, range.from, range.to, store.timezone, who, limit + 1],
      );
      const lines = rows.rows.slice(0, limit).map((row) =>
        auditLine({
          at: row.at,
          actor: row.actor,
          action: row.action,
          detail:
            row.detail && typeof row.detail === "object" ? row.detail : {},
          subject: row.subject,
        }),
      );
      return {
        from: range.from,
        to: range.to,
        timezone: store.timezone,
        who,
        lines,
        more: rows.rows.length > limit,
        limit,
      };
    },

    async listOutbox(locationId: string, operator: boolean) {
      const rows = await pool.query<{
        channel: string;
        audience: string;
        to_label: string;
        kind: string;
        body: string;
        secret: string | null;
        created_at: Date;
      }>(
        `SELECT channel, audience, to_label, kind, body, secret, created_at
           FROM byrdview.outbox_message
          WHERE location_id = $1
         UNION ALL
         SELECT 'TEXT', 'OWNER', contact, 'OWNER_NOTICE', body, NULL, due_at
           FROM byrdview.ladder_notice
          WHERE location_id = $1 AND due_at <= now()
          ORDER BY created_at DESC
          LIMIT 100`,
        [locationId],
      );
      return {
        sent: 0 as const,
        items: rows.rows.map((row) => ({
          channel: row.channel,
          audience: row.audience,
          to: row.to_label,
          kind: row.kind,
          body: row.body,
          // Only the person who opened the store reads a simulated code,
          // standing in for the customer's phone.
          code: operator ? row.secret : null,
          hasCode: row.secret !== null,
          delivery: "NOT_SENT" as const,
          at: row.created_at.toISOString(),
        })),
      };
    },

    async retryMocks(locationId: string) {
      const sources = [
        "cards",
        "machines",
        "wdf",
        "phone",
        "text",
      ] as const;
      const results = [];
      for (const source of sources) {
        results.push(await this.callMock(locationId, source));
      }
      await publish(locationId);
      return { results, lockMoved: false as const, moneySent: false as const };
    },

    async listIntegrations(locationId: string) {
      const latest = await pool.query<{
        source: Source;
        result: SimResult;
        detail: string;
        created_at: Date;
      }>(
        `SELECT DISTINCT ON (source) source, result, detail, created_at
           FROM byrdview.integration_attempt
          WHERE location_id = $1
          ORDER BY source, created_at DESC`,
        [locationId],
      );
      const counts = await pool.query<{ source: Source; n: number }>(
        `SELECT source, count(*)::int AS n
           FROM byrdview.integration_attempt
          WHERE location_id = $1
          GROUP BY source`,
        [locationId],
      );
      const last = new Map(latest.rows.map((row) => [row.source, row]));
      const count = new Map(counts.rows.map((row) => [row.source, row.n]));
      return {
        mode: "SIMULATED" as const,
        sources: SOURCES.map((source) => {
          const row = last.get(source);
          const idle = simulate(source, "status");
          return {
            source,
            title: SOURCE_TITLES[source],
            adapter: "mock" as const,
            path:
              source === "payments" ? "/api/mock/refund" : `/api/mock/${source}`,
            callable: source !== "payments",
            result: row?.result ?? idle.result,
            detail: row?.detail ?? idle.detail,
            attempts: count.get(source) ?? 0,
            at: row?.created_at.toISOString() ?? null,
          };
        }),
      };
    },

    async listSeams(locationId: string) {
      const rows = await pool.query<{
        seam: SimulatedSeam;
        state: SimulatedState;
      }>(
        `SELECT seam, state FROM byrdview.simulated_seam WHERE location_id = $1`,
        [locationId],
      );
      const known = new Map(rows.rows.map((row) => [row.seam, row.state]));
      return {
        activation: {
          recorded: true,
          verification: "PENDING" as const,
          activation: "OFF" as const,
        },
        seams: SIMULATED_SEAMS.map((seam) => {
          const state = known.get(seam) ?? "UNKNOWN";
          return { seam, state, meaning: seamMeaning(seam, state) };
        }),
      };
    },

    async setSeam(
      locationId: string,
      seam: SimulatedSeam,
      state: SimulatedState,
    ) {
      await pool.query(
        `INSERT INTO byrdview.simulated_seam (location_id, seam, state, updated_at)
         VALUES ($1, $2, $3, now())
         ON CONFLICT (location_id, seam)
         DO UPDATE SET state = EXCLUDED.state, updated_at = now()`,
        [locationId, seam, state],
      );
      if (seam !== "DOOR") {
        await recordSimulation(
          pool,
          locationId,
          "wdf",
          seam.toLowerCase(),
          state,
        );
      }
      await pool.query(
        `INSERT INTO byrdview.audit (id, location_id, at, actor, action, detail)
         VALUES ($1, $2, now(), 'OWNER', 'simulated_seam', $3::jsonb)`,
        [
          randomUUID(),
          locationId,
          JSON.stringify({ seam, state, verified: false, lockMoved: false }),
        ],
      );
      return {
        seam,
        state,
        meaning: seamMeaning(seam, state),
      };
    },

    async postServiceMessage(
      locationId: string,
      situationId: string,
      text: string,
    ) {
      assertSituationId(situationId);
      const saved = await tx(async (client) => {
        await lockLocation(client, locationId);
        const situation = await client.query<{
          id: string;
          customer_token: string | null;
          status: string;
        }>(
          `SELECT id, customer_token, status FROM byrdview.situation
            WHERE id = $1 AND location_id = $2`,
          [situationId, locationId],
        );
        const current = situation.rows[0];
        if (!current || current.status !== "OPEN")
          throw new StoreError("UNKNOWN_SITUATION");
        if (!current.customer_token) throw new StoreError("NO_THREAD");
        const at = new Date();
        await client.query(
          `INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
           VALUES ($1, $2, 'CUSTOMER_SERVICE', $3, $4)`,
          [randomUUID(), situationId, text, at],
        );
        await audit(client, locationId, "CUSTOMER_SERVICE", "service_message", {
          situationId,
          verified: false,
          refundPosted: false,
        });
        await recordSimulation(client, locationId, "text", "service-reply");
        await queueOutbox(client, {
          locationId,
          channel: "TEXT",
          audience: "CUSTOMER",
          to: "The customer on this report",
          kind: "SERVICE_MESSAGE",
          body: `Customer Service wrote on your report. Open your report page to read it. This text was not sent.`,
        });
        return { token: current.customer_token, at: at.toISOString() };
      });
      await publish(locationId, saved.token);
      return { sent: true, at: saved.at };
    },

    snapshot(locationId: string) {
      return tx((client) => readSnapshot(client, locationId));
    },

    insights(locationId: string) {
      return tx((client) => readInsights(client, locationId));
    },

    catalog(locationId: string) {
      return tx((client) => readCatalog(client, locationId));
    },

    async setSelection(locationId: string, code: string, choice: Choice) {
      const problems = await tx(async (client) => {
        await lockLocation(client, locationId);
        const problem = await problemByCode(client, locationId, code);
        if (!problem) throw new StoreError("UNKNOWN_EVENT");
        assertChoice(toDef(problem), choice);
        await client.query(
          `UPDATE byrdview.selection
             SET enabled = $3, path = $4, customized = true, updated_at = now()
           WHERE location_id = $1 AND problem_id = $2`,
          [locationId, problem.id, choice.enabled, choice.path],
        );
        await audit(client, locationId, "OWNER", "selection", {
          code,
          enabled: choice.enabled,
          path: choice.path,
        });
        return readCatalog(client, locationId);
      });
      await publish(locationId);
      return problems;
    },

    async addProblem(locationId: string, input: unknown) {
      const next = normalizeProblem(input);
      const result = await tx(async (client) => {
        await lockLocation(client, locationId);
        const found = await client.query<{
          id: string;
          code: string;
          safety: boolean;
          customer_facing: boolean;
          self_action: "MARK_UNAVAILABLE" | null;
        }>(
          `SELECT p.id, p.code, p.safety, p.customer_facing, p.self_action
             FROM byrdview.problem p
            WHERE lower(p.title) = lower($1)
              AND (p.system = true OR p.added_by IS NULL OR p.added_by = $2)`,
          [next.title, locationId],
        );
        const existing = found.rows[0];
        if (existing) {
          if (!existing.safety) {
            const path = existing.customer_facing
              ? "MANAGER"
              : existing.self_action
                ? "SELF"
                : "OWNER";
            await client.query(
              `UPDATE byrdview.selection
                 SET enabled = true, path = $3, customized = true, updated_at = now()
               WHERE location_id = $1 AND problem_id = $2`,
              [locationId, existing.id, path],
            );
          }
          return { created: false, code: existing.code };
        }
        // Problems made for camera rules have their own limit and do not use this one.
        const count = await client.query<{ n: string }>(
          `SELECT count(*)::text AS n FROM byrdview.problem p
            WHERE NOT EXISTS
              (SELECT 1 FROM byrdview.camera_rule r WHERE r.problem_code = p.code)`,
        );
        if (Number(count.rows[0]?.n ?? 0) >= 80)
          throw new StoreError("BAD_SETTINGS");
        const id = randomUUID();
        const code = `c${randomBytes(4).toString("hex")}`;
        const path = next.customerFacing
          ? "MANAGER"
          : next.selfAction
            ? "SELF"
            : "OWNER";
        await client.query(
          `INSERT INTO byrdview.problem
            (id, code, source, title, summary, customer_facing, self_action, safety, wait, system, added_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, false, 'NONE', false, $8)`,
          [
            id,
            code,
            next.source,
            next.title,
            next.summary,
            next.customerFacing,
            next.selfAction,
            locationId,
          ],
        );
        await client.query(
          `INSERT INTO byrdview.selection
            (location_id, problem_id, enabled, path, customized)
           VALUES ($1, $2, true, $3, true)`,
          [locationId, id, path],
        );
        await audit(client, locationId, "OWNER", "problem_added", {
          code,
          title: next.title,
        });
        return { created: true, code };
      });
      await publish(locationId);
      return result;
    },

    async setStoreBusiness(locationId: string, open: boolean) {
      const recorded = await pool.query<{ set_store_business: boolean }>(
        `SELECT byrdview.set_store_business($1, $2)`,
        [locationId, open],
      );
      await publish(locationId);
      return { openedForBusiness: recorded.rows[0]?.set_store_business === true };
    },

    async readDecisions(locationId: string): Promise<StoreDecisions> {
      const row = await pool.query<{ decisions: unknown }>(
        `SELECT decisions FROM byrdview.location WHERE id = $1`,
        [locationId],
      );
      return decisionsFrom(row.rows[0]?.decisions);
    },

    async saveDecisions(locationId: string, patch: Record<string, unknown>) {
      if (refusesF1(patch)) throw new StoreError("F1_REQUIRED");
      const saved = await tx(async (client) => {
        await lockLocation(client, locationId);
        const currentRow = await client.query<{ decisions: unknown }>(
          `SELECT decisions FROM byrdview.location WHERE id = $1 FOR UPDATE`,
          [locationId],
        );
        let next = decisionsFrom({
          ...decisionsFrom(currentRow.rows[0]?.decisions),
          ...patch,
        });
        if (typeof patch.diaryText === "string") {
          next = withDiary(next, patch.diaryText);
        }
        if (typeof patch.drillId === "string") {
          const note = typeof patch.drillNote === "string" ? patch.drillNote : "";
          next = withDrill(next, patch.drillId, note);
        }
        if (typeof patch.supervisionPulse === "string") {
          next = withPulse(next, patch.supervisionPulse);
        }
        await client.query(
          `UPDATE byrdview.location SET decisions = $2::jsonb WHERE id = $1`,
          [locationId, JSON.stringify(next)],
        );
        await audit(client, locationId, "OWNER", "decisions", {
          backupApprover: next.backupApprover.length > 0,
          vgmMayRequest: next.vgmMayRequest,
          escalationReviewed: next.escalationReviewed,
          vgmMayAct: next.vgmMayAct,
          pulseAnswers: next.supervisionPulse.length,
          ackMinutes: next.ackMinutes,
          fallbackMinutes: next.fallbackMinutes,
          mfaMethod: next.mfaMethod,
          textPreference: next.textPreference,
          formulaSaved: next.hoursSavedFormula.length > 0,
        });
        return next;
      });
      await publish(locationId);
      return saved;
    },

    async mayAgree(
      locationId: string,
      session: { principalId: string; accountKind: "OPERATOR" | "STAFF" },
    ) {
      if (session.accountKind === "OPERATOR") return true;
      const decisions = await this.readDecisions(locationId);
      if (decisions.vgmMayAct) {
        const desk = await pool.query(
          `SELECT 1 FROM byrdview.desk_grant
            WHERE location_id = $1 AND principal_id = $2 AND desk = 'MANAGER'`,
          [locationId, session.principalId],
        );
        if ((desk.rowCount ?? 0) > 0) return true;
      }
      if (!decisions.backupApprover) return false;
      try {
        const found = await pool.query<{ email: string }>(
          `SELECT lower(email) AS email
             FROM freebyrd_identity_scope.account
            WHERE principal_id = $1`,
          [session.principalId],
        );
        return found.rows[0]?.email === decisions.backupApprover;
      } catch {
        return false;
      }
    },

    async updateSettings(locationId: string, next: Partial<OwnerSettings>) {
      const settings = await tx(async (client) => {
        await lockLocation(client, locationId);
        if (next.storeOpen !== undefined) {
          await client.query(
            "UPDATE byrdview.location SET store_open = $2 WHERE id = $1",
            [locationId, next.storeOpen],
          );
        }
        if (next.markUnavailableAllowed !== undefined) {
          await client.query(
            "UPDATE byrdview.location SET mark_unavailable_allowed = $2 WHERE id = $1",
            [locationId, next.markUnavailableAllowed],
          );
        }
        if (next.creditLimitCents !== undefined) {
          await client.query(
            "UPDATE byrdview.location SET credit_limit_cents = $2 WHERE id = $1",
            [locationId, next.creditLimitCents],
          );
        }
        if (next.hoursEnabled !== undefined) {
          await client.query(
            "UPDATE byrdview.location SET hours_enabled = $2 WHERE id = $1",
            [locationId, next.hoursEnabled],
          );
        }
        if (next.openMinute !== undefined) {
          await client.query(
            "UPDATE byrdview.location SET open_minute = $2 WHERE id = $1",
            [locationId, next.openMinute],
          );
        }
        if (next.closeMinute !== undefined) {
          await client.query(
            "UPDATE byrdview.location SET close_minute = $2 WHERE id = $1",
            [locationId, next.closeMinute],
          );
        }
        if (next.timezone !== undefined) {
          await client.query(
            "UPDATE byrdview.location SET timezone = $2 WHERE id = $1",
            [locationId, next.timezone],
          );
        }
        if (next.quietStartMinute !== undefined) {
          await client.query(
            "UPDATE byrdview.location SET quiet_start_minute = $2 WHERE id = $1",
            [locationId, next.quietStartMinute],
          );
        }
        if (next.quietEndMinute !== undefined) {
          await client.query(
            "UPDATE byrdview.location SET quiet_end_minute = $2 WHERE id = $1",
            [locationId, next.quietEndMinute],
          );
        }
        const row = await lockLocation(client, locationId);
        if (
          row.hours_enabled &&
          (row.open_minute == null ||
            row.close_minute == null ||
            row.open_minute === row.close_minute)
        )
          throw new StoreError("BAD_SETTINGS");
        await audit(client, locationId, "OWNER", "settings", { ...next });
        return settingsOf(await applyHours(client, row));
      });
      await publish(locationId);
      return settings;
    },

    async saveQuestionNote(
      locationId: string,
      input: unknown,
      accountKind: "OPERATOR" | "STAFF" = "OPERATOR",
    ) {
      const note = questionNote(input);
      const saved = await tx(async (client) => {
        await lockLocation(client, locationId);
        const row = await lockLocation(client, locationId);
        const previous = notesOf(row.question_notes)[note.code] ?? "";
        if (accountKind !== "OPERATOR") {
          await client.query(
            `INSERT INTO byrdview.config_draft
              (id, location_id, code, previous, next, state)
             VALUES ($1,$2,$3,$4,$5,'PENDING_CONFIRMATION')`,
            [randomUUID(), locationId, note.code, previous, note.text],
          );
          return {
            questionNotes: notesOf(row.question_notes),
            pending: true as const,
            state: "PENDING_CONFIRMATION" as const,
          };
        }
        await client.query(
          `UPDATE byrdview.location
              SET question_notes = CASE
                    WHEN $3 = '' THEN COALESCE(question_notes, '{}'::jsonb) - $2
                    ELSE COALESCE(question_notes, '{}'::jsonb) || jsonb_build_object($2, $3::text)
                  END,
                  config_revision = config_revision + 1
            WHERE id = $1`,
          [locationId, note.code, note.text],
        );
        await client.query(
          `INSERT INTO byrdview.config_history
            (id, location_id, code, previous, next, actor)
           VALUES ($1,$2,$3,$4,$5,'OPERATOR')`,
          [randomUUID(), locationId, note.code, previous, note.text],
        );
        await audit(client, locationId, "OWNER", "question", {
          code: note.code,
          saved: note.text.length > 0,
        });
        const next = await lockLocation(client, locationId);
        return {
          questionNotes: notesOf(next.question_notes),
          pending: false as const,
          state: "APPROVED" as const,
        };
      });
      await publish(locationId);
      return { ...saved, activated: false as const };
    },

    async listPeople(locationId: string) {
      const place = await pool.query<{ name: string }>(
        `SELECT name FROM byrdview.location WHERE id = $1`,
        [locationId],
      );
      const rows = await pool.query<{
        email: string;
        role: string;
        principal_id: string | null;
        desks: string[] | null;
      }>(
        `SELECT s.email, s.role, s.principal_id::text AS principal_id,
                COALESCE(array_agg(g.desk) FILTER (WHERE g.desk IS NOT NULL), ARRAY[]::text[]) AS desks
           FROM byrdview.staff_role s
           LEFT JOIN byrdview.desk_grant g
             ON g.location_id = s.location_id AND g.principal_id = s.principal_id
          WHERE s.location_id = $1
          GROUP BY s.email, s.role, s.principal_id
          ORDER BY s.email`,
        [locationId],
      );
      return {
        location: place.rows[0]?.name ?? "",
        people: rows.rows.map((row) => ({
          email: row.email,
          role: row.role,
          desks: row.desks ?? [],
          scope: place.rows[0]?.name ?? "this store",
        })),
      };
    },

    async revokePerson(locationId: string, email: string) {
      const normalized = normalizeEmail(email);
      if (!normalized) throw new StoreError("BAD_ACCOUNT");
      const result = await tx(async (client) => {
        const found = await client.query<{ principal_id: string | null }>(
          `DELETE FROM byrdview.staff_role
            WHERE location_id = $1 AND email = $2
            RETURNING principal_id::text`,
          [locationId, normalized],
        );
        const principalId = found.rows[0]?.principal_id;
        if (!found.rowCount) throw new StoreError("BAD_ACCOUNT");
        let returned = 0;
        if (principalId) {
          await client.query(
            `DELETE FROM byrdview.desk_grant
              WHERE location_id = $1 AND principal_id = $2`,
            [locationId, principalId],
          );
          // Work this person had not finished must not sit with nobody.
          returned = await returnWork(
            client,
            locationId,
            principalId,
            `${normalized} was removed from this store. This work is back with the owner. Nobody was sent.`,
          );
        }
        await audit(client, locationId, "OWNER", "person_removed", {
          email: normalized,
          workReturned: returned,
        });
        return { principalId, returned };
      });
      if (result.returned > 0) await publish(locationId);
      return {
        removed: true as const,
        email: normalized,
        desksRemoved: Boolean(result.principalId),
        workReturned: result.returned,
      };
    },

    async listDrafts(locationId: string) {
      const rows = await pool.query<{
        id: string;
        code: string;
        previous: string;
        next: string;
        state: string;
        created_at: Date;
      }>(
        `SELECT id, code, previous, next, state, created_at
           FROM byrdview.config_draft
          WHERE location_id = $1 AND state = 'PENDING_CONFIRMATION'
          ORDER BY created_at DESC
          LIMIT 40`,
        [locationId],
      );
      const history = await pool.query<{
        code: string;
        previous: string;
        next: string;
        actor: string;
        created_at: Date;
      }>(
        `SELECT code, previous, next, actor, created_at
           FROM byrdview.config_history
          WHERE location_id = $1
          ORDER BY created_at DESC
          LIMIT 40`,
        [locationId],
      );
      return {
        drafts: rows.rows.map((row) => ({
          id: row.id,
          code: row.code,
          previous: row.previous,
          next: row.next,
          state: row.state,
          at: row.created_at.toISOString(),
        })),
        history: history.rows.map((row) => ({
          code: row.code,
          previous: row.previous,
          next: row.next,
          actor: row.actor,
          at: row.created_at.toISOString(),
        })),
      };
    },

    async approveDraft(locationId: string, draftId: string) {
      assertSituationId(draftId);
      const saved = await tx(async (client) => {
        await lockLocation(client, locationId);
        const draft = await client.query<{
          code: string;
          previous: string;
          next: string;
          state: string;
        }>(
          `SELECT code, previous, next, state
             FROM byrdview.config_draft
            WHERE id = $1 AND location_id = $2
            FOR UPDATE`,
          [draftId, locationId],
        );
        const row = draft.rows[0];
        if (!row || row.state !== "PENDING_CONFIRMATION")
          throw new StoreError("BAD_SETTINGS");
        await client.query(
          `UPDATE byrdview.location
              SET question_notes = CASE
                    WHEN $3 = '' THEN COALESCE(question_notes, '{}'::jsonb) - $2
                    ELSE COALESCE(question_notes, '{}'::jsonb) || jsonb_build_object($2, $3::text)
                  END,
                  config_revision = config_revision + 1
            WHERE id = $1`,
          [locationId, row.code, row.next],
        );
        await client.query(
          `UPDATE byrdview.config_draft SET state = 'APPROVED' WHERE id = $1`,
          [draftId],
        );
        await client.query(
          `INSERT INTO byrdview.config_history
            (id, location_id, code, previous, next, actor)
           VALUES ($1,$2,$3,$4,$5,'OPERATOR')`,
          [randomUUID(), locationId, row.code, row.previous, row.next],
        );
        return { code: row.code, previous: row.previous, next: row.next };
      });
      await publish(locationId);
      return { ...saved, activated: false as const };
    },

    async explainSituation(locationId: string, situationId: string) {
      assertSituationId(situationId);
      const found = await pool.query<{
        id: string;
        title: string;
        kind: string;
        priority: string;
        config_revision: number;
        status: string;
        opened_at: Date;
      }>(
        `SELECT id, title, kind, priority, config_revision, status, opened_at
           FROM byrdview.situation
          WHERE id = $1 AND location_id = $2`,
        [situationId, locationId],
      );
      const row = found.rows[0];
      if (!row) throw new StoreError("UNKNOWN_SITUATION");
      const notices = await pool.query<{ n: number; stopped: number }>(
        `SELECT count(*)::int AS n,
                count(*) FILTER (WHERE stopped)::int AS stopped
           FROM byrdview.ladder_notice
          WHERE situation_id = $1`,
        [situationId],
      );
      const packet = await pool.query<{ state: string }>(
        `SELECT state FROM byrdview.decision_packet WHERE situation_id = $1`,
        [situationId],
      );
      const work = await pool.query<{
        state: string;
        detail: string;
        fallback_note: string | null;
        verified_at: Date | null;
      }>(
        `SELECT state, detail, fallback_note, verified_at
           FROM byrdview.work_order WHERE situation_id = $1`,
        [situationId],
      );
      const version = row.config_revision;
      const order = work.rows[0];
      return {
        situationId: row.id,
        title: row.title,
        configRevision: version,
        stages: [
          {
            stage: "Report",
            detail: `${row.kind} opened ${row.opened_at.toISOString()}. Status ${row.status}. Priority ${row.priority}.`,
            ruleVersion: version,
          },
          {
            stage: "Notices",
            detail: `${notices.rows[0]?.n ?? 0} recorded, ${notices.rows[0]?.stopped ?? 0} stopped. Delivery is not sent.`,
            ruleVersion: version,
          },
          {
            stage: "Decision",
            detail: packet.rows[0]?.state ?? "No owner packet.",
            ruleVersion: version,
          },
          {
            stage: "Work order",
            detail: order
              ? `${order.state}. ${order.detail} ${order.fallback_note ?? ""}`.trim()
              : "No work order. A work order alone would not complete this case.",
            ruleVersion: version,
          },
          {
            stage: "Verification",
            detail: order?.verified_at
              ? `A person recorded a check at ${order.verified_at.toISOString()}. That is not a vendor proof.`
              : "Nobody has recorded verification.",
            ruleVersion: version,
          },
        ],
      };
    },

    async submitRefund(locationId: string, situationId: string) {
      assertSituationId(situationId);
      const saved = await tx(async (client) => {
        await lockLocation(client, locationId);
        const auth = await client.query(
          `SELECT id FROM byrdview.written_authorization
            WHERE situation_id = $1 AND location_id = $2
            LIMIT 1`,
          [situationId, locationId],
        );
        if (auth.rows.length === 0) throw new StoreError("NOT_APPROVED");
        const request = await client.query(
          `SELECT id FROM byrdview.follow_through
            WHERE situation_id = $1 AND kind = 'REFUND_REQUESTED'
            LIMIT 1`,
          [situationId],
        );
        if (request.rows.length === 0) throw new StoreError("NOT_ELIGIBLE");
        const told = REFUND_SUBMITTED_LINE;
        // Recording it twice must not tell the customer twice.
        const already = await client.query(
          `SELECT 1 FROM byrdview.follow_through
            WHERE situation_id = $1 AND kind = 'NOTE'
              AND actor = 'CUSTOMER_SERVICE' AND body = $2
            LIMIT 1`,
          [situationId, told],
        );
        if (already.rows.length > 0)
          return { submitted: true as const, moneySent: false as const, told };
        await client.query(
          `INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
           VALUES ($1, $2, 'CUSTOMER_SERVICE', $3, now())`,
          [randomUUID(), situationId, told],
        );
        await client.query(
          `INSERT INTO byrdview.follow_through
            (id, location_id, situation_id, kind, body, actor, created_at)
           VALUES ($1,$2,$3,'NOTE',$4,'CUSTOMER_SERVICE',now())`,
          [randomUUID(), locationId, situationId, told],
        );
        await setRefundSteps(client, situationId, [
          "The refund request was recorded as submitted.",
          "No money was sent from this app.",
          "The charge is not verified.",
        ]);
        return { submitted: true as const, moneySent: false as const, told };
      });
      await publish(locationId);
      return saved;
    },

    async verifyIncident(locationId: string, situationId: string) {
      assertSituationId(situationId);
      const saved = await tx(async (client) => {
        await lockLocation(client, locationId);
        const order = await client.query<{ verified_at: Date | null }>(
          `SELECT verified_at FROM byrdview.work_order
            WHERE situation_id = $1 AND location_id = $2
            FOR UPDATE`,
          [situationId, locationId],
        );
        const current = order.rows[0];
        if (!current) throw new StoreError("NOT_ELIGIBLE");
        const note =
          "A person recorded a check. This is not a vendor proof.";
        await client.query(
          `INSERT INTO byrdview.follow_through
            (id, location_id, situation_id, kind, body, actor, created_at)
           VALUES ($1,$2,$3,'NOTE',$4,'OWNER',now())`,
          [randomUUID(), locationId, situationId, note],
        );
        if (!current.verified_at) {
          await client.query(
            `UPDATE byrdview.work_order SET verified_at = now() WHERE situation_id = $1`,
            [situationId],
          );
          return {
            completed: false as const,
            reason:
              "Verification recorded. The stability window has not passed, so this stays open.",
          };
        }
        const ready = await client.query<{ open: boolean }>(
          `SELECT verified_at + interval '24 hours' <= now() AS open
             FROM byrdview.work_order WHERE situation_id = $1`,
          [situationId],
        );
        if (ready.rows[0]?.open !== true) {
          return {
            completed: false as const,
            reason: "The stability window has not passed. The incident stays open.",
          };
        }
        await client.query(
          `UPDATE byrdview.situation
              SET status = 'CLOSED', closed_at = now(), closed_by = 'OWNER',
                  resolution_note = $2
            WHERE id = $1 AND status = 'OPEN'`,
          [
            situationId,
            "Closed after a person recorded verification and the stability window passed. That is not a vendor proof.",
          ],
        );
        return {
          completed: true as const,
          reason:
            "Closed after a person recorded verification and the stability window passed. That is not a vendor proof.",
        };
      });
      await publish(locationId);
      return saved;
    },

    async dispatchWork(locationId: string, situationId: string) {
      assertSituationId(situationId);
      const saved = await tx(async (client) => {
        await lockLocation(client, locationId);
        const found = await client.query(
          `SELECT id FROM byrdview.situation
            WHERE id = $1 AND location_id = $2 AND status = 'OPEN'`,
          [situationId, locationId],
        );
        if (!found.rows[0]) throw new StoreError("UNKNOWN_SITUATION");
        return dispatchOnce(client, locationId, situationId);
      });
      await publish(locationId);
      return saved;
    },

    async acceptEvent(
      locationId: string,
      event: {
        source: EventSource;
        kind: string;
        subject: string;
      },
    ): Promise<AcceptResult> {
      const result = await tx((client) =>
        acceptInTransaction(client, locationId, event),
      );
      const { talkToken, ...body } = result;
      await publish(locationId, talkToken);
      return body;
    },

    async place(locationId: string) {
      const rows = await pool.query<{ id: string; slug: string }>(
        "SELECT id, slug FROM byrdview.location WHERE id = $1",
        [locationId],
      );
      return rows.rows[0] ?? null;
    },

    async findCameraDelivery(locationId: string, raw: string) {
      const digest = createHash("sha256").update(raw).digest();
      const found = await pool.query(
        `SELECT 1 FROM byrdview.provider_delivery
          WHERE location_id = $1 AND provider = 'rhombus' AND delivery_digest = $2`,
        [locationId, digest],
      );
      if ((found.rowCount ?? 0) === 0) return null;
      return tx((client) => readCameraDelivery(client, locationId, digest));
    },

    async acceptCameraDelivery(
      locationId: string,
      raw: string,
      alerts: readonly DeliveredAlert[],
      lineageId: string | null = null,
    ): Promise<CameraIngressResult> {
      // Every delivery that reaches here was signed by the camera vendor.
      // The desk has no simulated camera.
      const digest = createHash("sha256").update(raw).digest();
      const result = await tx((client) =>
        acceptCameraInTransaction(
          client,
          locationId,
          raw,
          digest,
          alerts,
          lineageId,
        ),
      );
      if (!result.ignored || result.issues.length > 0)
        await publish(locationId);
      return result;
    },

    async reply(token: string, text: string): Promise<TalkView> {
      const result = await tx((client) =>
        replyInTransaction(client, token, text),
      );
      await publish(result.locationId, token);
      return result.talk;
    },

    readTalk(token: string) {
      return tx((client) => readTalk(client, token));
    },

    talkForStaff(locationId: string, situationId: string) {
      return tx(async (client) => {
        const found = await client.query<{ customer_token: string | null }>(
          `SELECT customer_token
             FROM byrdview.situation
            WHERE id = $1 AND location_id = $2`,
          [situationId, locationId],
        );
        const token = found.rows[0]?.customer_token;
        if (!token) throw new StoreError("UNKNOWN_SITUATION");
        return readTalk(client, token);
      });
    },

    async talkParty(token: string) {
      const rows = await pool.query<{
        location_id: string;
        visitor_id: string | null;
        slug: string;
        public_id: string | null;
      }>(
        `SELECT s.location_id, s.visitor_id, l.slug, l.public_id
           FROM byrdview.situation s
           JOIN byrdview.location l ON l.id = s.location_id
          WHERE s.customer_token = $1`,
        [token],
      );
      const row = rows.rows[0];
      if (!row) return null;
      return {
        locationId: row.location_id,
        visitorId: row.visitor_id,
        slug: row.slug,
        publicId: row.public_id,
      };
    },

    async closeSituation(
      locationId: string,
      situationId: string,
      reason: string,
    ) {
      assertSituationId(situationId);
      const clean = reason.replace(/\s+/g, " ").trim();
      if (clean.length < 1 || clean.length > 200)
        throw new StoreError("BAD_REPLY");
      const line = `The store closed this report: ${clean}. Nothing is verified as fixed, and no refund was sent.`;
      const closed = await tx(async (client) => {
        await lockLocation(client, locationId);
        const found = await client.query<SituationRow>(
          `SELECT * FROM byrdview.situation
            WHERE id = $1 AND location_id = $2
            FOR UPDATE`,
          [situationId, locationId],
        );
        const current = found.rows[0];
        if (!current) throw new StoreError("UNKNOWN_SITUATION");
        if (current.status === "CLOSED")
          return { view: mapSituation(current), token: current.customer_token };
        const at = new Date();
        const closedNow = await client.query<{ close_customer_report: boolean }>(
          `SELECT byrdview.close_customer_report($1,$2,$3,$4,$5)`,
          [locationId, situationId, clean, line, at],
        );
        if (closedNow.rows[0]?.close_customer_report === false) {
          return { view: mapSituation(current), token: current.customer_token };
        }
        if (current.action === "MARK_UNAVAILABLE" && current.machine_id) {
          await client.query(
            `UPDATE byrdview.machine SET status = 'AVAILABLE'
              WHERE location_id = $1 AND id = $2`,
            [locationId, current.machine_id],
          );
        }
        if (
          current.kind === "VGM_WATCH" &&
          /\b(verified|fixed|resolved)\b/i.test(clean)
        ) {
          const saved = decisionsFrom(
            (
              await client.query<{ decisions: unknown }>(
                `SELECT decisions FROM byrdview.location WHERE id = $1`,
                [locationId],
              )
            ).rows[0]?.decisions,
          );
          if (saved.vgmMayAct) {
            await client.query(
              `UPDATE byrdview.location SET decisions = $2::jsonb WHERE id = $1`,
              [
                locationId,
                JSON.stringify(decisionsFrom({ ...saved, vgmMayAct: false })),
              ],
            );
          }
          await audit(client, locationId, "OWNER", "vgm_stop_line", {
            situationId,
            verified: false,
            actingOff: true,
          });
        }
        return {
          view: mapSituation({
            ...current,
            status: "CLOSED",
            closed_at: at,
          }),
          token: current.customer_token,
        };
      });
      await publish(locationId, closed.token);
      return closed.view;
    },

    async reopenSituation(locationId: string, situationId: string) {
      const opened = await tx(async (client) => {
        await lockLocation(client, locationId);
        const found = await client.query<SituationRow>(
          `SELECT * FROM byrdview.situation
            WHERE id = $1 AND location_id = $2
            FOR UPDATE`,
          [situationId, locationId],
        );
        const current = found.rows[0];
        if (!current) throw new StoreError("UNKNOWN_SITUATION");
        if (current.status !== "CLOSED")
          return { view: mapSituation(current), token: current.customer_token };
        const at = new Date();
        await client.query(
          `UPDATE byrdview.situation
             SET status = 'OPEN', closed_at = NULL, closed_by = NULL
           WHERE id = $1`,
          [situationId],
        );
        await client.query(
          `UPDATE byrdview.conversation
             SET state = 'AWAITING', updated_at = $2
           WHERE situation_id = $1`,
          [situationId, at],
        );
        await client.query(
          `UPDATE byrdview.journey
             SET closure = NULL
           WHERE situation_id = $1`,
          [situationId],
        );
        await client.query(
          `INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
           VALUES ($1, $2, 'OWNER', $3, $4)`,
          [
            randomUUID(),
            situationId,
            "The store put this report back on the desk. Nothing is verified.",
            at,
          ],
        );
        await audit(client, locationId, "OWNER", "situation_reopened", {
          situationId,
          verified: false,
        });
        return {
          view: mapSituation({
            ...current,
            status: "OPEN",
            closed_at: null,
          }),
          token: current.customer_token,
        };
      });
      await publish(locationId, opened.token);
      return opened.view;
    },

    async restoreMachine(locationId: string, machineId: string) {
      await tx(async (client) => {
        await lockLocation(client, locationId);
        const machine = await client.query(
          `UPDATE byrdview.machine SET status = 'AVAILABLE'
            WHERE location_id = $1 AND id = $2 AND retired_at IS NULL
            RETURNING id`,
          [locationId, machineId],
        );
        if (machine.rowCount === 0) throw new StoreError("UNKNOWN_MACHINE");
        const open = await client.query<{ id: string }>(
          `UPDATE byrdview.situation
             SET status = 'CLOSED', closed_at = now(), closed_by = 'OWNER'
           WHERE location_id = $1
             AND machine_id = $2
             AND status = 'OPEN'
             AND action = 'MARK_UNAVAILABLE'
           RETURNING id`,
          [locationId, machineId],
        );
        const at = new Date();
        for (const row of open.rows)
          await closeOpenConversation(
            client,
            row.id,
            at,
            "Marked available on this desk. That is not a verified repair.",
          );
        await audit(client, locationId, "OWNER", "machine_restored", {
          machineId,
        });
        await recordMachineSignal(client, {
          locationId,
          machineId,
          kind: "UP",
          source: "OWNER",
          detail:
            "The owner marked this machine available. That is not a verified repair.",
        });
        await watchMachine(client, locationId, machineId);
        await reviewVgm(client, locationId);
      });
      await publish(locationId);
    },

    async noteMachine(
      locationId: string,
      input: { machineId: string; kind: MachineSignalKind; detail: string },
    ) {
      const proposals = await tx(async (client) => {
        await lockLocation(client, locationId);
        await recordMachineSignal(client, {
          locationId,
          machineId: input.machineId,
          kind: input.kind,
          source: "MACHINE_HOOK",
          detail: input.detail,
        });
        await recordSimulation(client, locationId, "machines", "hook");
        return reviewVgm(client, locationId);
      });
      await publish(locationId);
      return { recorded: true as const, connected: false as const, proposals };
    },

    async decideVgm(
      locationId: string,
      situationId: string,
      choice: "AGREED" | "DECLINED" | "WATCHING",
    ) {
      assertSituationId(situationId);
      const decided = await tx(async (client) => {
        await lockLocation(client, locationId);
        const found = await client.query<{
          state: "PROPOSED" | "AGREED" | "DECLINED" | "WATCHING";
          agreed_line: string;
          declined_line: string;
          watch_until: Date | null;
          customer_token: string | null;
        }>(
          `SELECT d.state, d.agreed_line, d.declined_line, d.watch_until, s.customer_token
             FROM byrdview.situation s
             JOIN byrdview.vgm_decision d ON d.situation_id = s.id
            WHERE s.id = $1 AND s.location_id = $2 AND s.kind = 'VGM_WATCH'
            FOR UPDATE`,
          [situationId, locationId],
        );
        const row = found.rows[0];
        if (!row) return null;
        const watchDue =
          row.state === "WATCHING" &&
          row.watch_until !== null &&
          row.watch_until.getTime() <= Date.now();
        if (row.state !== "PROPOSED" && !watchDue) {
          return {
            situationId,
            state: row.state,
            duplicate: true as const,
            token: row.customer_token,
          };
        }
        if (choice === "AGREED") {
          const gate = await gateApproval(client, locationId, situationId);
          if (gate !== "OK") throw new StoreError(gate);
        }
        const at = new Date();
        const watchUntil =
          choice === "WATCHING"
            ? new Date(at.getTime() + 7 * 24 * 60 * 60 * 1000)
            : null;
        const line =
          choice === "AGREED"
            ? row.agreed_line
            : choice === "WATCHING"
              ? `${WATCH_LINE} Asked again after ${watchUntil?.toISOString()}.`
              : row.declined_line;
        await client.query(
          `UPDATE byrdview.vgm_decision
              SET state = $2, decided_at = $3, watch_until = $4
            WHERE situation_id = $1`,
          [situationId, choice, at, watchUntil],
        );
        await client.query(
          `INSERT INTO byrdview.follow_through
            (id, location_id, situation_id, kind, body, actor, created_at)
           VALUES ($1,$2,$3,$4,$5,'OWNER',$6)`,
          [
            randomUUID(),
            locationId,
            situationId,
            choice === "AGREED"
              ? "AUTHORIZED"
              : choice === "DECLINED"
                ? "DECLINED"
                : "NOTE",
            line,
            at,
          ],
        );
        if (choice === "AGREED") {
          await writeAuthorization(client, locationId, situationId, line);
          // Agreeing to machine work assigns it, unless it is already assigned.
          const machineWork = await client.query(
            `SELECT 1 FROM byrdview.situation s
              WHERE s.id = $1 AND s.machine_id IS NOT NULL
                AND NOT EXISTS (
                  SELECT 1 FROM byrdview.work_order w WHERE w.situation_id = s.id
                )`,
            [situationId],
          );
          if ((machineWork.rowCount ?? 0) > 0)
            await assignInTransaction(client, locationId, situationId, "VIRTUAL_GM");
        }
        const decisions = decisionsFrom(
          (
            await client.query<{ decisions: unknown }>(
              `SELECT decisions FROM byrdview.location WHERE id = $1`,
              [locationId],
            )
          ).rows[0]?.decisions,
        );
        if (choice === "AGREED" && decisions.vgmMayRequest) {
          await client.query(
            `INSERT INTO byrdview.follow_through
              (id, location_id, situation_id, kind, body, actor, created_at)
             VALUES ($1,$2,$3,'NOTE',$4,'OWNER',$5)`,
            [
              randomUUID(),
              locationId,
              situationId,
              "Request recorded from the agreement. Nobody was sent, nothing was ordered, and nothing is verified.",
              at,
            ],
          );
        }
        await audit(client, locationId, "OWNER", "vgm_decided", {
          situationId,
          choice,
          verified: false,
          requestRecorded: choice === "AGREED" && decisions.vgmMayRequest,
        });
        return {
          situationId,
          state: choice,
          duplicate: false as const,
          token: row.customer_token,
        };
      });
      if (decided) await publish(locationId, decided.token);
      return decided;
    },

    async renameMachine(
      locationId: string,
      machineId: string,
      rawName: unknown,
    ) {
      const name = normalizeName(rawName);
      if (!name) throw new StoreError("BAD_SETTINGS");
      const renamed = await tx(async (client) => {
        await lockLocation(client, locationId);
        const current = await client.query<{ name: string }>(
          `SELECT name FROM byrdview.machine
            WHERE location_id = $1 AND id = $2 AND retired_at IS NULL
            FOR UPDATE`,
          [locationId, machineId],
        );
        const previous = current.rows[0]?.name;
        if (!previous) throw new StoreError("UNKNOWN_MACHINE");
        if (previous === name) return name;
        const clash = await client.query(
          `SELECT 1 FROM byrdview.machine
            WHERE location_id = $1 AND lower(name) = lower($2) AND id <> $3
              AND retired_at IS NULL`,
          [locationId, name, machineId],
        );
        if ((clash.rowCount ?? 0) > 0) throw new StoreError("NAME_IN_USE");
        await client.query(
          `UPDATE byrdview.machine SET name = $3
            WHERE location_id = $1 AND id = $2`,
          [locationId, machineId, name],
        );
        const open = await client.query<{ id: string; title: string }>(
          `SELECT id, title FROM byrdview.situation
            WHERE location_id = $1 AND machine_id = $2 AND status = 'OPEN'`,
          [locationId, machineId],
        );
        const suffix = ` · ${previous}`;
        for (const row of open.rows) {
          const title = row.title.endsWith(suffix)
            ? `${row.title.slice(0, -suffix.length)} · ${name}`
            : row.title;
          await client.query(
            `UPDATE byrdview.situation
               SET machine_name = $2, title = $3
             WHERE id = $1`,
            [row.id, name, title],
          );
        }
        await audit(client, locationId, "OWNER", "machine_renamed", {
          machineId,
          name,
        });
        return name;
      });
      await publish(locationId);
      return { name: renamed };
    },

    async releaseDue() {
      const places = await pool.query<{ id: string }>(
        "SELECT id FROM byrdview.location",
      );
      let promoted = 0;
      for (const place of places.rows) {
        const due = await tx(async (client) => {
          const location = await lockLocation(client, place.id);
          const next = await applyHours(client, location);
          const found = await client.query<{
            source: EventSource;
            kind: string;
            subject: string;
            simulated: boolean;
          }>(
            `SELECT n.source, n.kind, n.subject,
                    n.reason LIKE 'Simulated event.%' AS simulated
               FROM byrdview.notice n
               JOIN byrdview.problem p ON p.id = n.problem_id
               JOIN byrdview.location l ON l.id = n.location_id
              WHERE n.location_id = $1
                AND (
                  (n.promote_at IS NOT NULL AND n.promote_at <= now())
                  OR (p.wait = 'WHILE_OPEN' AND l.store_open = false)
                )`,
            [place.id],
          );
          return {
            events: found.rows,
            hoursChanged: next.store_open !== location.store_open,
          };
        });
        if (due.hoursChanged) await publish(place.id);
        for (const event of due.events) {
          const result = await this.acceptEvent(place.id, {
            source: event.source,
            kind: event.kind,
            subject: event.subject,
          });
          // A scripted event stays marked when the wait turns it into open work.
          if (event.simulated && result.created && result.situation) {
            await pool.query(
              `UPDATE byrdview.situation
                  SET reason = 'Simulated event. ' || reason
                WHERE id = $1 AND reason NOT LIKE 'Simulated event.%'`,
              [result.situation.id],
            );
            await publish(place.id);
          }
          if (result.created && result.route !== "SET_ASIDE") promoted += 1;
        }
      }
      return promoted;
    },

    async cameraDoor(locationId: string) {
      const existing = await pool.query<{ connection_id: string }>(
        `SELECT connection_id FROM byrdview.camera_ingress WHERE location_id = $1`,
        [locationId],
      );
      const found = existing.rows[0]?.connection_id;
      const connectionId =
        found ??
        (
          await pool.query<{ connection_id: string }>(
            `INSERT INTO byrdview.camera_ingress (connection_id, location_id)
             VALUES ($1, $2)
             ON CONFLICT (location_id) DO UPDATE SET location_id = EXCLUDED.location_id
             RETURNING connection_id`,
            [randomBytes(16).toString("hex"), locationId],
          )
        ).rows[0]?.connection_id;
      const counts = await pool.query<{
        deliveries: number;
        captured: number;
        issues: number;
        last_at: Date | null;
      }>(
        `SELECT count(*)::int AS deliveries,
                count(*) FILTER (WHERE outcome = 'CAPTURED')::int AS captured,
                count(*) FILTER (WHERE outcome = 'ISSUE')::int AS issues,
                max(received_at) AS last_at
           FROM byrdview.camera_inbox
          WHERE location_id = $1`,
        [locationId],
      );
      const row = counts.rows[0];
      return {
        path: connectionId ? `/api/ingress/v1/${connectionId}` : "",
        deliveries: row?.deliveries ?? 0,
        captured: row?.captured ?? 0,
        issues: row?.issues ?? 0,
        lastAt: row?.last_at ? row.last_at.toISOString() : null,
        certified: false as const,
        watching: "unknown" as const,
      };
    },

    /** The store a webhook address belongs to. Null when no store has that address. */
    async doorbellLocation(connectionId: string) {
      const bound = await pool.query<{ location_id: string }>(
        `SELECT location_id FROM byrdview.camera_ingress WHERE connection_id = $1`,
        [connectionId],
      );
      return bound.rows[0]?.location_id ?? null;
    },

    /**
     * The problem a camera rule opens at this store. It is made the first time
     * the rule fires, and renamed when the rule's name becomes known or changes.
     * Null when this store already has as many camera rules as it may.
     */
    cameraRuleProblem(
      locationId: string,
      ruleUuid: string,
      name: string | null,
    ) {
      return tx((client) =>
        ensureRuleProblem(client, locationId, ruleUuid, name),
      );
    },

    async acceptDoorbell(
      connectionId: string,
      raw: string,
      proof: "sha256" | "sha1" | "shared",
      alerts: readonly DeliveredAlert[],
      recognized: boolean,
      event: CameraEventDraft | null = null,
    ) {
      const locationId = await this.doorbellLocation(connectionId);
      if (!locationId) return null;
      const digest = createHash("sha256").update(raw).digest();
      const outcome = !recognized ? "CAPTURED" : alerts.length ? "ISSUE" : "IGNORED";
      const saved = await tx(async (client) => {
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO byrdview.camera_inbox
            (id, connection_id, location_id, verify_result, raw_body, delivery_digest, outcome)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (connection_id, delivery_digest) DO NOTHING
           RETURNING id`,
          [randomUUID(), connectionId, locationId, proof, raw, digest, outcome],
        );
        const inboxId = inserted.rows[0]?.id;
        if (!inboxId) return { duplicate: true as const };
        let eventId: string | null = null;
        if (event) {
          eventId = randomUUID();
          await client.query(
            `INSERT INTO byrdview.camera_event
              (id, inbox_id, location_id, shape, rule_uuid, event_uuid, device_uuid,
               rule_name, camera_name, activities, summary, occurred_at, outcome)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
            [
              eventId,
              inboxId,
              locationId,
              event.shape,
              event.ruleUuid,
              event.eventUuid,
              event.deviceUuid,
              event.ruleName,
              event.cameraName,
              event.activities.join(","),
              event.summary,
              event.atMs === null ? null : new Date(event.atMs),
              outcome,
            ],
          );
        }
        return {
          duplicate: false as const,
          deliver: outcome === "ISSUE",
          eventId,
        };
      });
      if (saved.duplicate) {
        const existing = await this.findCameraDelivery(locationId, raw);
        return {
          locationId,
          eventId: null,
          duplicate: true,
          captured: false,
          created: false,
          issues: existing?.issues ?? [],
        };
      }
      if (!saved.deliver) {
        return {
          locationId,
          eventId: saved.eventId,
          duplicate: false,
          captured: outcome === "CAPTURED",
          created: false,
          issues: [],
        };
      }
      const stored = await this.acceptCameraDelivery(locationId, raw, alerts);
      return {
        locationId,
        eventId: saved.eventId,
        duplicate: stored.duplicate,
        captured: false,
        created: stored.created,
        issues: stored.issues,
      };
    },

    /** The latest signed deliveries from the camera vendor, newest first. None is verified. */
    async cameraEvents(locationId: string) {
      const rows = await pool.query<{
        id: string;
        shape: "RULE" | "ORGANIZATION";
        rule_name: string | null;
        camera_name: string | null;
        device_uuid: string | null;
        activities: string;
        summary: string | null;
        occurred_at: Date | null;
        received_at: Date;
        outcome: "CAPTURED" | "ISSUE" | "IGNORED";
        detail: string | null;
      }>(
        `SELECT id, shape, rule_name, camera_name, device_uuid, activities, summary,
                occurred_at, received_at, outcome, detail
           FROM byrdview.camera_event
          WHERE location_id = $1
          ORDER BY received_at DESC
          LIMIT 25`,
        [locationId],
      );
      return rows.rows.map((row) => ({
        id: row.id,
        shape: row.shape,
        ruleName: row.rule_name,
        cameraName: row.camera_name,
        activities: row.activities ? row.activities.split(",") : [],
        summary: row.summary,
        at: (row.occurred_at ?? row.received_at).toISOString(),
        receivedAt: row.received_at.toISOString(),
        outcome: row.outcome,
        detail: row.detail,
        picture: row.occurred_at !== null && isCameraUuid(row.device_uuid),
        verification: "UNVERIFIED" as const,
      }));
    },

    /** Which camera and which moment a delivery was about. Null when it did not say. */
    async cameraEventTarget(locationId: string, eventId: string) {
      const rows = await pool.query<{
        device_uuid: string | null;
        occurred_at: Date | null;
      }>(
        `SELECT device_uuid, occurred_at FROM byrdview.camera_event
          WHERE id = $1 AND location_id = $2`,
        [eventId, locationId],
      );
      const row = rows.rows[0];
      if (!row?.device_uuid || !row.occurred_at || !isCameraUuid(row.device_uuid))
        return null;
      return { deviceUuid: row.device_uuid, atMs: row.occurred_at.getTime() };
    },

    /** What the camera vendor said about a delivery, once a lookup has found it. */
    async noteCameraEvent(eventId: string, detail: string) {
      const line = plainLine(detail, 700);
      if (!line) return;
      await pool.query(
        `UPDATE byrdview.camera_event SET detail = $2 WHERE id = $1`,
        [eventId, line],
      );
    },

    async createLocation(input: unknown) {
      const draft = parseStoreDraft(input);
      const id = randomUUID();
      try {
        await tx((client) =>
          insertConsoleStore(client, {
            id,
            slug: draft.slug,
            name: draft.name,
            city: draft.city,
            codeHash: hashCode(draft.code),
            timezone: draft.timezone,
            openMinute: draft.openMinute,
            closeMinute: draft.closeMinute,
          }),
        );
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "23505"
        )
          throw new StoreError("BAD_SETTINGS");
        throw error;
      }
      return { id, slug: draft.slug, name: draft.name };
    },
  };
}

function ruleSummary(name: string | null) {
  return name
    ? `The Rhombus camera rule “${name}” fired. The camera reported it. Nobody has checked it.`
    : "A Rhombus camera rule fired. Its name has not been looked up. Nobody has checked it.";
}

/** A store may have this many camera rules, so a flood of rule ids cannot fill the problem list. */
const CAMERA_RULE_LIMIT = 40;

async function ensureRuleProblem(
  client: PoolClient,
  locationId: string,
  ruleUuid: string,
  name: string | null,
): Promise<{ code: string; name: string } | null> {
  await lockLocation(client, locationId);
  const wanted = plainLine(name, 120) || null;
  const known = await client.query<{
    problem_code: string;
    name: string | null;
    id: string;
    title: string;
  }>(
    `SELECT r.problem_code, r.name, p.id, p.title
       FROM byrdview.camera_rule r
       JOIN byrdview.problem p ON p.code = r.problem_code
      WHERE r.location_id = $1 AND r.rule_uuid = $2`,
    [locationId, ruleUuid],
  );
  const row = known.rows[0];
  if (row) {
    if (!wanted || wanted === row.name)
      return { code: row.problem_code, name: row.name ?? row.title };
    // The name is known for the first time, or the rule was renamed at the vendor.
    for (const title of ruleTitles(wanted, ruleUuid)) {
      if (title.toLowerCase() === row.title.toLowerCase()) break;
      await client.query("SAVEPOINT camera_rule_title");
      try {
        await client.query(
          `UPDATE byrdview.problem SET title = $2, summary = $3
            WHERE id = $1 AND system = false`,
          [row.id, title, ruleSummary(wanted)],
        );
        await client.query("RELEASE SAVEPOINT camera_rule_title");
        break;
      } catch (error) {
        await client.query("ROLLBACK TO SAVEPOINT camera_rule_title");
        if (!uniqueViolation(error)) throw error;
      }
    }
    await client.query(
      `UPDATE byrdview.camera_rule SET name = $3
        WHERE location_id = $1 AND rule_uuid = $2`,
      [locationId, ruleUuid, wanted],
    );
    return { code: row.problem_code, name: wanted };
  }
  const count = await client.query<{ n: string }>(
    "SELECT count(*)::text AS n FROM byrdview.camera_rule WHERE location_id = $1",
    [locationId],
  );
  if (Number(count.rows[0]?.n ?? 0) >= CAMERA_RULE_LIMIT) return null;
  const code = `c${randomBytes(4).toString("hex")}`;
  for (const title of ruleTitles(wanted, ruleUuid)) {
    const id = randomUUID();
    // Another problem may already have this title. Then the next title is tried.
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO byrdview.problem
        (id, code, source, title, summary, customer_facing, self_action, safety, wait, system, added_by)
       VALUES ($1, $2, 'CAMERA', $3, $4, false, NULL, false, 'NONE', false, $5)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [id, code, title, ruleSummary(wanted), locationId],
    );
    if (!inserted.rows[0]) continue;
    await client.query(
      `INSERT INTO byrdview.selection
        (location_id, problem_id, enabled, path, customized)
       VALUES ($1, $2, true, 'OWNER', true)`,
      [locationId, id],
    );
    await client.query(
      `INSERT INTO byrdview.camera_rule (location_id, rule_uuid, problem_code, name)
       VALUES ($1, $2, $3, $4)`,
      [locationId, ruleUuid, code, wanted],
    );
    await audit(client, locationId, "SYSTEM", "problem_added", {
      code,
      title,
      source: "CAMERA",
      cameraRule: ruleUuid,
    });
    return { code, name: wanted ?? title };
  }
  return null;
}

function mapIssue(row: IssueRow): CameraIssue {
  return {
    id: row.id,
    kind: row.kind,
    subject: row.subject,
    eventCount: row.event_count,
    status: row.status,
    verification: row.verification,
    mode: row.mode,
  };
}

function uniqueViolation(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  );
}

async function readCameraDelivery(
  client: PoolClient,
  locationId: string,
  digest: Buffer,
): Promise<CameraIngressResult> {
  const rows = await client.query<IssueRow & { outcome: "ISSUE" | "IGNORED" }>(
    `SELECT d.outcome, i.id, i.kind, i.subject, i.event_count, i.status, i.verification, i.mode
       FROM byrdview.provider_delivery d
       LEFT JOIN byrdview.observation o ON o.delivery_id = d.id
       LEFT JOIN byrdview.operational_issue i ON i.id = o.issue_id
      WHERE d.location_id = $1
        AND d.provider = 'rhombus'
        AND d.delivery_digest = $2`,
    [locationId, digest],
  );
  const issues = rows.rows.filter((row) => row.id).map((row) => mapIssue(row));
  return {
    duplicate: true,
    ignored: rows.rows[0]?.outcome !== "ISSUE",
    created: false,
    issues,
  };
}

async function linkCameraIssue(
  client: PoolClient,
  locationId: string,
  deliveryId: string,
  alert: DeliveredAlert,
): Promise<{ created: boolean; issue: CameraIssue }> {
  const issueKey = `${alert.kind}:${alert.subject}`;
  const claim = () =>
    client.query<IssueRow>(
      `UPDATE byrdview.operational_issue
          SET event_count = event_count + 1,
              last_event_at = now()
        WHERE location_id = $1 AND issue_key = $2 AND status = 'OPEN'
        RETURNING id, kind, subject, event_count, status, verification, mode`,
      [locationId, issueKey],
    );
  const updated = await claim();
  let created = false;
  let row = updated.rows[0];
  if (!row) {
    try {
      const inserted = await client.query<IssueRow>(
        `INSERT INTO byrdview.operational_issue
          (id, location_id, issue_key, provider, kind, subject, status, verification, mode, event_count)
         VALUES ($1, $2, $3, 'rhombus', $4, $5, 'OPEN', 'UNVERIFIED', 'SHADOW', 1)
         RETURNING id, kind, subject, event_count, status, verification, mode`,
        [randomUUID(), locationId, issueKey, alert.kind, alert.subject],
      );
      row = inserted.rows[0];
      created = true;
    } catch (error) {
      if (!uniqueViolation(error)) throw error;
      const raced = await claim();
      row = raced.rows[0];
      if (!row) throw error;
    }
  }
  if (!row) throw new StoreError("UNKNOWN_EVENT");
  await client.query(
    `INSERT INTO byrdview.observation
      (id, delivery_id, issue_id, location_id, provider, kind, subject)
     VALUES ($1, $2, $3, $4, 'rhombus', $5, $6)`,
    [randomUUID(), deliveryId, row.id, locationId, alert.kind, alert.subject],
  );
  const accepted = await acceptInTransaction(
    client,
    locationId,
    alert,
    "label" in alert ? alert.label : undefined,
  );
  if (accepted.created && accepted.situation) {
    await client.query(
      `UPDATE byrdview.situation SET reason = $2 || ' ' || reason WHERE id = $1`,
      [accepted.situation.id, REAL_CAMERA_LINE],
    );
  }
  return { created, issue: mapIssue(row) };
}

async function acceptCameraInTransaction(
  client: PoolClient,
  locationId: string,
  raw: string,
  digest: Buffer,
  alerts: readonly DeliveredAlert[],
  lineageId: string | null,
): Promise<CameraIngressResult> {
  await lockLocation(client, locationId);
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO byrdview.provider_delivery
      (id, location_id, provider, delivery_digest, raw_body, outcome, lineage_id)
     VALUES ($1, $2, 'rhombus', $3, $4, $5, $6)
     ON CONFLICT (location_id, provider, delivery_digest) DO NOTHING
     RETURNING id`,
    [
      randomUUID(),
      locationId,
      digest,
      raw,
      alerts.length === 0 ? "IGNORED" : "ISSUE",
      lineageId,
    ],
  );
  const deliveryId = inserted.rows[0]?.id;
  if (!deliveryId) return readCameraDelivery(client, locationId, digest);
  // A signed delivery from the camera vendor is not a mock result, so nothing
  // is written to the mock tables.
  if (alerts.length === 0) {
    return { duplicate: false, ignored: true, created: false, issues: [] };
  }
  const issues: CameraIssue[] = [];
  let created = false;
  for (const alert of alerts) {
    const linked = await linkCameraIssue(
      client,
      locationId,
      deliveryId,
      alert,
    );
    if (linked.created) created = true;
    issues.push(linked.issue);
  }
  return { duplicate: false, ignored: false, created, issues };
}

async function acceptInTransaction(
  client: PoolClient,
  locationId: string,
  event: { source: EventSource; kind: string; subject: string },
  /** The name for the card, when the caller knows a better one than the problem gives. */
  labelOverride?: string,
): Promise<AcceptResult & { talkToken: string | null }> {
  const location = await applyHours(
    client,
    await lockLocation(client, locationId),
  );
  const problem = await problemByCode(client, locationId, event.kind);
  if (!problem || problem.source !== event.source)
    throw new StoreError("UNKNOWN_EVENT");
  const subject = event.subject.trim();
  if (subject.length === 0 || subject.length > 80)
    throw new StoreError("UNKNOWN_EVENT");
  let machine: Machine | undefined;
  if (problem.source === "MACHINE") {
    const found = await client.query<{
      id: string;
      name: string;
      kind: MachineKind;
      status: Machine["status"];
    }>(
      `SELECT id, name, kind, status FROM byrdview.machine
        WHERE location_id = $1 AND id = $2 AND retired_at IS NULL`,
      [locationId, subject],
    );
    const row = found.rows[0];
    if (!row) throw new StoreError("UNKNOWN_MACHINE");
    machine = row;
  }
  const key = `${event.source}:${event.kind}:${subject}`;
  const open = await client.query<SituationRow>(
    `SELECT * FROM byrdview.situation
      WHERE location_id = $1 AND dedupe_key = $2 AND status = 'OPEN'
      FOR UPDATE`,
    [locationId, key],
  );
  if (open.rows[0])
    return {
      created: false,
      route: open.rows[0].route,
      situation: mapSituation(open.rows[0]),
      notice: null,
      talkToken: open.rows[0].customer_token,
    };
  const notices = await client.query<NoticeRow>(
    `SELECT * FROM byrdview.notice
      WHERE location_id = $1 AND dedupe_key = $2
      FOR UPDATE`,
    [locationId, key],
  );
  const label = labelOverride ?? labelFor(problem, subject, machine?.name);
  const settings = settingsOf(location);
  const legacy = problem.system && !problem.customized;
  const alternates = machine
    ? (
        await client.query<{ name: string }>(
          `SELECT name FROM byrdview.machine
            WHERE location_id = $1 AND id <> $2 AND status = 'AVAILABLE'
              AND retired_at IS NULL
            ORDER BY id`,
          [locationId, machine.id],
        )
      ).rows.map((row) => row.name)
    : [];
  const decision = legacy
    ? {
        ...decideRoute(
          { kind: event.kind, subject },
          settings,
          notices.rowCount !== 0,
          label,
        ),
        opening: null as string | null,
      }
    : planConfigured({
        event: { kind: event.kind, subject },
        problem: toDef(problem),
        choice: {
          enabled: problem.enabled ?? false,
          path: problem.path ?? "SET_ASIDE",
        },
        settings,
        alreadySetAside: (notices.rowCount ?? 0) > 0,
        label,
        alternateMachines: alternates,
        cycleCents: cycleCents(machine?.kind ?? null),
      });

  if (decision.route === "SET_ASIDE") {
    const existing = notices.rows[0];
    if (existing) {
      const due =
        existing.promote_at != null &&
        existing.promote_at.getTime() <= Date.now();
      if (due) {
        await client.query(
          "UPDATE byrdview.notice SET promote_at = NULL WHERE id = $1",
          [existing.id],
        );
      }
      return {
        created: false,
        route: "SET_ASIDE",
        situation: null,
        notice: mapNotice(due ? { ...existing, promote_at: null } : existing),
        talkToken: null,
      };
    }
    const promoteAt = waitMillis(problem.wait);
    const notice = mapNotice({
      id: randomUUID(),
      dedupe_key: key,
      source: event.source,
      kind: event.kind,
      subject,
      title: decision.title,
      reason: decision.reason,
      steps: decision.steps,
      created_at: new Date(),
      promote_at: promoteAt == null ? null : new Date(Date.now() + promoteAt),
    });
    await client.query(
      `INSERT INTO byrdview.notice
        (id, location_id, problem_id, dedupe_key, source, kind, subject, title, reason, steps, created_at, promote_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12)`,
      [
        notice.id,
        locationId,
        problem.id,
        key,
        event.source,
        event.kind,
        subject,
        decision.title,
        decision.reason,
        JSON.stringify(decision.steps),
        notice.at,
        notice.promoteAt,
      ],
    );
    return {
      created: true,
      route: "SET_ASIDE",
      situation: null,
      notice,
      talkToken: null,
    };
  }

  if ((notices.rowCount ?? 0) > 0) {
    await client.query(
      "DELETE FROM byrdview.notice WHERE location_id = $1 AND dedupe_key = $2",
      [locationId, key],
    );
  }
  if (decision.action === "MARK_UNAVAILABLE" && machine) {
    await client.query(
      `UPDATE byrdview.machine SET status = 'UNAVAILABLE'
        WHERE location_id = $1 AND id = $2`,
      [locationId, machine.id],
    );
  }
  const situationId = randomUUID();
  const token =
    decision.route === "MANAGER" ? randomBytes(16).toString("hex") : null;
  const opened = new Date();
  await client.query(
    `INSERT INTO byrdview.situation
      (id, location_id, problem_id, dedupe_key, source, kind, subject, title, reason, steps,
       route, status, machine_id, machine_name, action, resolution_note, customer_token, opened_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,'OPEN',$12,$13,$14,NULL,$15,$16)`,
    [
      situationId,
      locationId,
      problem.id,
      key,
      event.source,
      event.kind,
      subject,
      decision.title,
      decision.reason,
      JSON.stringify(decision.steps),
      decision.route,
      machine?.id ?? null,
      machine?.name ?? null,
      decision.action,
      token,
      opened,
    ],
  );
  if (token && decision.opening) {
    await client.query(
      `INSERT INTO byrdview.conversation (situation_id, state, updated_at)
       VALUES ($1, 'AWAITING', $2)`,
      [situationId, opened],
    );
    await client.query(
      `INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
       VALUES ($1, $2, 'MANAGER', $3, $4)`,
      [randomUUID(), situationId, decision.opening, opened],
    );
  }
  if (decision.action === "MARK_UNAVAILABLE") {
    await recordLedger(
      client,
      locationId,
      situationId,
      "MARK_UNAVAILABLE",
      null,
      "The machine was marked unavailable. Nothing was sent to a card network.",
    );
    if (machine) {
      await recordMachineSignal(client, {
        locationId,
        machineId: machine.id,
        kind: "DOWN",
        source: event.source === "CUSTOM" ? "CUSTOMER" : "MACHINE_HOOK",
        detail:
          "The machine was marked unavailable. That is not a verified failure.",
      });
    }
  }
  await reviewVgm(client, locationId);
  await audit(client, locationId, "SYSTEM", "event", {
    kind: event.kind,
    subject,
    route: decision.route,
  });
  const situation = mapSituation({
    id: situationId,
    dedupe_key: key,
    source: event.source,
    kind: event.kind,
    subject,
    title: decision.title,
    reason: decision.reason,
    steps: decision.steps,
    route: decision.route as Situation["route"],
    status: "OPEN",
    machine_id: machine?.id ?? null,
    machine_name: machine?.name ?? null,
    action: decision.action,
    resolution_note: null,
    customer_token: token,
    opened_at: opened,
    closed_at: null,
  });
  return {
    created: true,
    route: decision.route,
    situation,
    notice: null,
    talkToken: token,
  };
}

async function replyInTransaction(
  client: PoolClient,
  token: string,
  text: string,
) {
  const found = await client.query<
    SituationRow & {
      location_id: string;
      state: "AWAITING" | "CLARIFY";
      credit_limit_cents: number | null;
    }
  >(
    `SELECT s.*, c.state, l.credit_limit_cents
       FROM byrdview.situation s
       JOIN byrdview.conversation c ON c.situation_id = s.id
       JOIN byrdview.location l ON l.id = s.location_id
      WHERE s.customer_token = $1
      FOR UPDATE OF s`,
    [token],
  );
  const current = found.rows[0];
  if (!current) throw new StoreError("UNKNOWN_SITUATION");
  if (current.state !== "AWAITING" && current.state !== "CLARIFY")
    throw new StoreError("BAD_REPLY");
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (trimmed.length < 1 || trimmed.length > 500)
    throw new StoreError("BAD_REPLY");
  let machineKind: MachineKind | null = null;
  if (current.machine_id) {
    const machine = await client.query<{ kind: MachineKind }>(
      "SELECT kind FROM byrdview.machine WHERE location_id = $1 AND id = $2",
      [current.location_id, current.machine_id],
    );
    machineKind = machine.rows[0]?.kind ?? null;
  }
  const prior = await client.query<{
    speaker: "MANAGER" | "CUSTOMER";
    body: string;
  }>(
    `SELECT speaker, body FROM byrdview.message
      WHERE situation_id = $1
      ORDER BY at ASC, CASE speaker WHEN 'CUSTOMER' THEN 0 ELSE 1 END, id ASC`,
    [current.id],
  );
  const facts = {
    code: current.kind,
    title: current.title,
    text: trimmed,
    state: current.state,
    creditLimitCents: current.credit_limit_cents,
    cycleCents: cycleCents(machineKind),
    action: current.action,
    label: current.machine_name ?? current.title,
    history: prior.rows.slice(-12),
  };
  let turn = await agentReply(facts);
  const viaAgent = turn !== null;
  if (!turn) {
    try {
      turn = customerTurn(facts);
    } catch {
      throw new StoreError("BAD_REPLY");
    }
  }
  const at = new Date();
  await client.query(
    `INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
     VALUES ($1, $2, 'CUSTOMER', $3, $4)`,
    [randomUUID(), current.id, trimmed, at],
  );
  for (const [index, line] of turn.lines.entries()) {
    await client.query(
      `INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
       VALUES ($1, $2, 'MANAGER', $3, $4)`,
      [randomUUID(), current.id, line, new Date(at.getTime() + index + 1)],
    );
  }
  const state =
    turn.state === "CLARIFY"
      ? "CLARIFY"
      : turn.state === "RESOLVED"
        ? "RESOLVED"
        : turn.state === "ESCALATED"
          ? "ESCALATED"
          : "AWAITING";
  await client.query(
    `UPDATE byrdview.conversation SET state = $2, updated_at = $3 WHERE situation_id = $1`,
    [current.id, state, at],
  );
  if (turn.state === "ESCALATED") {
    await client.query(
      `UPDATE byrdview.situation
         SET route = 'OWNER', reason = $2, steps = $3::jsonb
       WHERE id = $1`,
      [
        current.id,
        turn.lines[0] ?? current.reason,
        JSON.stringify([
          "The virtual manager was talking with the customer.",
          "The conversation left what this store allows.",
          "You have the transcript and the decision.",
        ]),
      ],
    );
  }
  await audit(client, current.location_id, "MANAGER", "reply", {
    situationId: current.id,
    state,
    viaAgent,
  });
  return {
    locationId: current.location_id,
    talk: await readTalk(client, token),
  };
}

function nextStepFrom(steps: unknown): string {
  const lines = Array.isArray(steps)
    ? steps.filter(
        (line): line is string =>
          typeof line === "string" && line.trim().length > 0,
      )
    : [];
  if (lines.length === 0) {
    return "A person at the store has the next step. Nothing is verified.";
  }
  return lines.join(" ");
}

async function readTalk(client: PoolClient, token: string): Promise<TalkView> {
  const found = await client.query<{
    title: string;
    state: TalkView["state"];
    status: string;
    steps: unknown;
    customer_report: string | null;
    remedy: string | null;
    told_customer: string | null;
    delivery: string | null;
    closure: string | null;
    stopped: number;
    refunds: number;
  }>(
    `SELECT s.title, c.state, s.status, s.steps,
            j.customer_report, j.remedy, j.told_customer, j.delivery, j.closure,
            (SELECT count(*)::int FROM byrdview.ladder_notice n
              WHERE n.situation_id = s.id AND n.stopped) AS stopped,
            (SELECT count(*)::int FROM byrdview.follow_through f
              WHERE f.situation_id = s.id AND f.kind = 'REFUND_REQUESTED') AS refunds
       FROM byrdview.situation s
       JOIN byrdview.conversation c ON c.situation_id = s.id
       LEFT JOIN byrdview.journey j ON j.situation_id = s.id
      WHERE s.customer_token = $1`,
    [token],
  );
  const head = found.rows[0];
  if (!head) throw new StoreError("UNKNOWN_SITUATION");
  const messages = await client.query<{
    speaker: TalkMessage["speaker"];
    body: string;
    at: Date;
  }>(
    `SELECT m.speaker, m.body, m.at
       FROM byrdview.message m
       JOIN byrdview.situation s ON s.id = m.situation_id
      WHERE s.customer_token = $1
      ORDER BY m.at ASC, CASE m.speaker WHEN 'CUSTOMER' THEN 0 ELSE 1 END, m.id ASC`,
    [token],
  );
  const cash = (head.told_customer ?? "").includes("Cash");
  // Only say a refund was requested once a request is on record. A card
  // report on its own is a pending remedy, not a request.
  const remedy =
    head.refunds > 0
      ? "A refund was requested. No money has been sent. It is not verified."
      : head.remedy === "PENDING"
        ? "No refund request is on record yet. Customer Service looks at this charge. No money has been sent."
        : cash
        ? "Cash and coin stay with a person at the store. No money is sent from this app."
        : "No remedy is requested.";
  return {
    title: head.title,
    state: head.state,
    messages: messages.rows.map((message) => ({
      speaker: message.speaker,
      body: message.body,
      at: message.at.toISOString(),
    })),
    closed: head.state !== "AWAITING" && head.state !== "CLARIFY",
    record: {
      issue: `${head.title}. Your words stay in the thread below.`,
      nextStep: nextStepFrom(head.steps),
      verifiedFact: "This is not a verified equipment fact.",
      remedy,
      delivery:
        "Not sent. A delivery record would not mean someone accepted the case.",
      acknowledgement:
        head.stopped > 0
          ? "A person acknowledged this. That does not close it."
          : "No acknowledgement is recorded.",
      resolution: "Not verified.",
      closure:
        head.status === "CLOSED"
          ? head.closure ||
            "Closed with a reason. The outcome is not verified."
          : "Still open. Closing is a separate step.",
    },
  };
}

async function publicSeams(pool: Pool, locationId: string) {
  const rows = await pool.query<{
    seam: SimulatedSeam;
    state: SimulatedState;
  }>(
    `SELECT seam, state FROM byrdview.simulated_seam WHERE location_id = $1`,
    [locationId],
  );
  const known = new Map(rows.rows.map((row) => [row.seam, row.state]));
  return SIMULATED_SEAMS.filter((seam) => seam !== "DOOR").map((seam) => {
    const state = known.get(seam) ?? "UNKNOWN";
    return { seam, state, meaning: seamMeaning(seam, state) };
  });
}

async function readSnapshot(
  client: PoolClient,
  locationId: string,
): Promise<StoreSnapshot> {
  const location = await client.query<LocationRow>(
    `SELECT ${LOCATION_COLUMNS}
       FROM byrdview.location WHERE id = $1`,
    [locationId],
  );
  const row = location.rows[0];
  if (!row) throw new StoreError("UNKNOWN_SITUATION");
  const current = await applyHours(client, row);
  const machines = await client.query<Machine>(
    `SELECT id, name, kind, status FROM byrdview.machine
      WHERE location_id = $1 AND retired_at IS NULL ORDER BY id`,
    [locationId],
  );
  await stampOverdue(client, locationId);
  const reports = await client.query<{ machine_id: string; reporters: number }>(
    `SELECT machine_id, count(DISTINCT visitor_id)::int AS reporters
       FROM (
         SELECT s.machine_id, ic.visitor_id
           FROM byrdview.incident_customer ic
           JOIN byrdview.situation s ON s.id = ic.situation_id
          WHERE s.location_id = $1 AND s.status = 'OPEN' AND s.machine_id IS NOT NULL
         UNION
         SELECT machine_id, visitor_id
           FROM byrdview.situation
          WHERE location_id = $1 AND status = 'OPEN' AND source = 'CUSTOM'
            AND machine_id IS NOT NULL AND visitor_id IS NOT NULL
       ) people
      GROUP BY machine_id`,
    [locationId],
  );
  const reporters = new Map(
    reports.rows.map((item) => [item.machine_id, item.reporters]),
  );
  const week = await client.query<{ machine_id: string; reports: number }>(
    `SELECT machine_id, count(*)::int AS reports
       FROM byrdview.situation
      WHERE location_id = $1
        AND status = 'OPEN'
        AND source = 'CUSTOM'
        AND machine_id IS NOT NULL
        AND opened_at > now() - interval '7 days'
      GROUP BY machine_id`,
    [locationId],
  );
  const weekReports = new Map(
    week.rows.map((item) => [item.machine_id, item.reports]),
  );
  const checks = await client.query<{
    phone_last4: string;
    code: string;
    expires_at: Date;
  }>(
    `SELECT right(v.phone, 4) AS phone_last4, c.code, c.expires_at
       FROM byrdview.visitor_challenge c
       JOIN byrdview.visitor v ON v.id = c.visitor_id
      WHERE c.location_id = $1
        AND c.used_at IS NULL
        AND c.expires_at > now()
      ORDER BY c.created_at DESC`,
    [locationId],
  );
  const situationSql = `SELECT s.*, v.name AS visitor_name, right(v.phone, 4) AS visitor_phone_last4,
            (SELECT m.speaker FROM byrdview.message m
              WHERE m.situation_id = s.id
              ORDER BY m.at DESC, m.id DESC
              LIMIT 1) AS last_speaker,
            d.state AS vgm_state,
            d.agree_label AS vgm_agree,
            d.watch_until AS vgm_watch_until,
            j.unit AS journey_unit,
            j.customer_report AS journey_report,
            j.remedy AS journey_remedy,
            j.told_customer AS journey_told,
            j.delivery AS journey_delivery,
            j.closure AS journey_closure,
            p.happened AS packet_happened,
            p.impact AS packet_impact,
            p.did AS packet_did,
            p.unknowns AS packet_unknowns,
            p.options AS packet_options,
            p.deadline AS packet_deadline,
            p.if_no_response AS packet_if_no,
            p.state AS packet_state,
            w.state AS work_state,
            w.detail AS work_detail,
            w.fallback_note AS work_fallback,
            w.verified_at AS work_verified,
            w.assigned_to AS work_assigned_to,
            w.assigned_principal::text AS work_assigned_principal,
            w.assigned_by AS work_assigned_by,
            w.deadline AS work_deadline,
            w.accepted_at AS work_accepted_at,
            w.accepted_by AS work_accepted_by,
            w.done_at AS work_done_at,
            w.done_by AS work_done_by,
            w.done_note AS work_done_note,
            w.outcome AS work_outcome,
            w.evidence_state AS work_evidence,
            w.evidence_note AS work_evidence_note,
            (SELECT f.body FROM byrdview.follow_through f
              WHERE f.situation_id = s.id AND f.kind = 'REFUND_REQUESTED'
              ORDER BY f.created_at
              LIMIT 1) AS refund_request,
            EXISTS (SELECT 1 FROM byrdview.written_authorization a
                     WHERE a.situation_id = s.id) AS refund_approved,
            EXISTS (SELECT 1 FROM byrdview.follow_through f
                     WHERE f.situation_id = s.id
                       AND f.kind = 'NOTE'
                       AND f.actor = 'CUSTOMER_SERVICE'
                       AND f.body = '${REFUND_SUBMITTED_LINE}') AS refund_submitted
       FROM byrdview.situation s
       LEFT JOIN byrdview.visitor v ON v.id = s.visitor_id
       LEFT JOIN byrdview.vgm_decision d ON d.situation_id = s.id
       LEFT JOIN byrdview.journey j ON j.situation_id = s.id
       LEFT JOIN byrdview.decision_packet p ON p.situation_id = s.id
       LEFT JOIN byrdview.work_order w ON w.situation_id = s.id
      WHERE s.location_id = $1 AND s.status = $2
      ORDER BY s.priority ASC, s.opened_at DESC`;
  const openSituations = await client.query<SituationRow>(
    `${situationSql} LIMIT 200`,
    [locationId, "OPEN"],
  );
  const closedSituations = await client.query<SituationRow>(
    `${situationSql} LIMIT 40`,
    [locationId, "CLOSED"],
  );
  const closedCount = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM byrdview.situation
      WHERE location_id = $1 AND status = 'CLOSED'`,
    [locationId],
  );
  const notices = await client.query<NoticeRow>(
    `SELECT * FROM byrdview.notice
      WHERE location_id = $1 ORDER BY created_at DESC
      LIMIT 80`,
    [locationId],
  );
  const staffCount = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM byrdview.staff_role WHERE location_id = $1`,
    [locationId],
  );
  const ruleCount = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM byrdview.selection WHERE location_id = $1`,
    [locationId],
  );
  const questionCount = Object.keys(notesOf(row.question_notes)).length;
  const openForBusiness = current.opened_for_business === true;
  const readiness = [
    {
      order: 1,
      stage: "Questions",
      recorded: questionCount > 0,
      detail:
        questionCount > 0
          ? `${questionCount} answers are saved. Saving one does not open the store.`
          : "Not recorded.",
    },
    {
      order: 2,
      stage: "People",
      recorded: true,
      detail: `The account opener is recorded. ${staffCount.rows[0]?.n ?? 0} more people are on this store.`,
    },
    {
      order: 3,
      stage: "Rules",
      recorded: (ruleCount.rows[0]?.n ?? 0) > 0,
      detail:
        (ruleCount.rows[0]?.n ?? 0) > 0
          ? "Rules are saved for this store."
          : "Not recorded.",
    },
    {
      order: 4,
      stage: "Connections",
      recorded: true,
      detail:
        "The mock providers are recorded. This is not a live device connection.",
    },
    {
      order: 5,
      stage: "Open for business",
      recorded: openForBusiness,
      detail: openForBusiness
        ? "You recorded this store as open. That does not certify a camera, a lock, or a payment."
        : "Not recorded.",
    },
  ];
  const counts = await client.query<{ open_n: number; new_n: number }>(
    `SELECT count(*) FILTER (WHERE status = 'OPEN')::int AS open_n,
            count(*) FILTER (
              WHERE status = 'OPEN' AND opened_at > now() - interval '1 day'
            )::int AS new_n
       FROM byrdview.situation
      WHERE location_id = $1`,
    [locationId],
  );
  const watching = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM byrdview.situation s
       JOIN byrdview.vgm_decision d ON d.situation_id = s.id
      WHERE s.location_id = $1
        AND s.status = 'OPEN'
        AND d.state = 'WATCHING'`,
    [locationId],
  );
  const signals = await client.query<{ machine_name: string; latest: Date }>(
    `SELECT machine_name, max(observed_at) AS latest
       FROM byrdview.machine_signal
      WHERE location_id = $1
      GROUP BY machine_id, machine_name`,
    [locationId],
  );
  const staleMachines = signals.rows
    .filter((item) => item.latest.getTime() < Date.now() - 24 * 60 * 60 * 1000)
    .map((item) => item.machine_name);
  const signalNote =
    signals.rows.length === 0
      ? "No machine signal is on record. A quiet floor is not a healthy machine."
      : staleMachines.length > 0
        ? "A machine that reported before has gone quiet. No recent signal is not a repair."
        : "A machine signal exists from the last day. It is a mock or a hand entry, not a live machine feed.";
  const decisionRow = await client.query<{ decisions: unknown }>(
    `SELECT decisions FROM byrdview.location WHERE id = $1`,
    [locationId],
  );
  const pulse = decisionsFrom(decisionRow.rows[0]?.decisions).supervisionPulse;
  const lastPulse = pulse[pulse.length - 1];
  const pulseDue =
    !lastPulse ||
    Date.now() - Date.parse(lastPulse.at) > 7 * 24 * 60 * 60 * 1000;
  const morning = {
    openIssues: counts.rows[0]?.open_n ?? 0,
    newSinceYesterday: counts.rows[0]?.new_n ?? 0,
    watching: watching.rows[0]?.n ?? 0,
    staleMachines,
    signalNote,
    pulseDue,
  };
  return {
    company: "FreeByrd",
    store: {
      id: row.id,
      name: row.name,
      city: row.city,
      slug: row.slug,
      publicId: row.public_id ?? undefined,
    },
    settings: settingsOf(current),
    readiness,
    questionNotes: notesOf(row.question_notes),
    machines: machines.rows.map((machine) => ({
      ...machine,
      reporters: reporters.get(machine.id) ?? 0,
      weekReports: weekReports.get(machine.id) ?? 0,
    })),
    situations: [...openSituations.rows, ...closedSituations.rows].map(
      mapSituation,
    ),
    closedOlder: Math.max(
      0,
      (closedCount.rows[0]?.n ?? 0) - closedSituations.rows.length,
    ),
    setAside: notices.rows.map(mapNotice),
    // With "prefer a text" the owner desk does not see return codes.
    returnChecks: (decisionsFrom(decisionRow.rows[0]?.decisions).textCodeOnPage
      ? checks.rows
      : []
    ).map((check) => ({
      phoneLast4: check.phone_last4,
      code: check.code,
      expiresAt: check.expires_at.toISOString(),
    })),
    morning,
  };
}

async function readCatalog(client: PoolClient, locationId: string) {
  const rows = await client.query<ProblemRow>(
    `SELECT p.id, p.code, p.source, p.title, p.summary, p.customer_facing, p.self_action,
            p.safety, p.wait, p.system, p.added_by, author.name AS added_name,
            s.enabled, s.path, s.customized
       FROM byrdview.problem p
       LEFT JOIN byrdview.selection s
         ON s.problem_id = p.id AND s.location_id = $1
       LEFT JOIN byrdview.location author ON author.id = p.added_by
      WHERE p.system = true OR p.added_by IS NULL OR p.added_by = $1
      ORDER BY p.system DESC, p.created_at ASC, p.title ASC`,
    [locationId],
  );
  return rows.rows.map(toView);
}

async function problemByCode(
  client: PoolClient,
  locationId: string,
  code: string,
) {
  const rows = await client.query<ProblemRow>(
    `SELECT p.id, p.code, p.source, p.title, p.summary, p.customer_facing, p.self_action,
            p.safety, p.wait, p.system, p.added_by, NULL::text AS added_name,
            s.enabled, s.path, s.customized
       FROM byrdview.problem p
       LEFT JOIN byrdview.selection s
         ON s.problem_id = p.id AND s.location_id = $1
      WHERE p.code = $2`,
    [locationId, code],
  );
  return rows.rows[0];
}

async function lockLocation(client: PoolClient, locationId: string) {
  const rows = await client.query<LocationRow>(
    `SELECT ${LOCATION_COLUMNS}
       FROM byrdview.location WHERE id = $1 FOR UPDATE`,
    [locationId],
  );
  const row = rows.rows[0];
  if (!row) throw new StoreError("UNKNOWN_SITUATION");
  return row;
}

async function closeOpenConversation(
  client: PoolClient,
  situationId: string,
  at: Date,
  line: string,
) {
  const convo = await client.query<{ state: string }>(
    "SELECT state FROM byrdview.conversation WHERE situation_id = $1 FOR UPDATE",
    [situationId],
  );
  const state = convo.rows[0]?.state;
  if (state !== "AWAITING" && state !== "CLARIFY") return;
  await client.query(
    `UPDATE byrdview.conversation SET state = 'CLOSED', updated_at = $2
      WHERE situation_id = $1`,
    [situationId, at],
  );
  await client.query(
    `INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
     VALUES ($1, $2, 'OWNER', $3, $4)`,
    [randomUUID(), situationId, line, at],
  );
}

async function applyHours(client: PoolClient, row: LocationRow) {
  if (!row.hours_enabled || row.open_minute == null || row.close_minute == null)
    return row;
  const open = doorsOpenAt(
    localMinute(new Date(), row.timezone),
    row.open_minute,
    row.close_minute,
  );
  if (open === row.store_open) return row;
  await client.query(
    "UPDATE byrdview.location SET store_open = $2 WHERE id = $1",
    [row.id, open],
  );
  return { ...row, store_open: open };
}

async function recordLedger(
  client: PoolClient,
  locationId: string,
  situationId: string,
  action: "MARK_UNAVAILABLE" | "RECORD_CREDIT",
  amountCents: number | null,
  note: string,
) {
  await client.query(
    `INSERT INTO byrdview.ledger_entry
      (id, location_id, situation_id, action_code, amount_cents, note)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [randomUUID(), locationId, situationId, action, amountCents, note],
  );
}

async function audit(
  client: Pool | PoolClient,
  locationId: string,
  actor: string,
  action: string,
  detail: unknown,
) {
  await client.query(
    `INSERT INTO byrdview.audit (id, location_id, at, actor, action, detail)
     VALUES ($1, $2, now(), $3, $4, $5::jsonb)`,
    [randomUUID(), locationId, actor, action, JSON.stringify(detail)],
  );
}

async function teachHandling(
  client: PoolClient,
  input: {
    locationId: string;
    kind: string;
    machineId: string | null;
    handling: Handling;
    taughtBy: "OWNER" | "CUSTOMER_SERVICE";
  },
) {
  await client.query(
    `INSERT INTO byrdview.handling_pattern
      (id, location_id, kind, machine_key, handling, taught_by, times_taught, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 1, now())
     ON CONFLICT (location_id, kind, machine_key, handling)
     DO UPDATE SET
       times_taught = byrdview.handling_pattern.times_taught + 1,
       taught_by = EXCLUDED.taught_by,
       updated_at = now()`,
    [
      randomUUID(),
      input.locationId,
      input.kind,
      input.machineId ?? "",
      input.handling,
      input.taughtBy,
    ],
  );
}

async function repeatTaughtHandling(
  client: PoolClient,
  input: {
    locationId: string;
    situationId: string;
    kind: string;
    machineId: string | null;
    at: Date;
  },
) {
  const taught = await client.query<{
    handling: Handling;
    times_taught: number;
  }>(
    `SELECT handling, times_taught
       FROM byrdview.handling_pattern
      WHERE location_id = $1 AND kind = $2 AND machine_key = $3`,
    [input.locationId, input.kind, input.machineId ?? ""],
  );
  const handling = chooseRepeat(
    taught.rows.map((row) => ({
      handling: row.handling,
      taught: row.times_taught,
    })),
    input.kind,
    input.machineId,
  );
  if (!handling) return;
  const line =
    handling === "REFUND_REQUEST" ? REPEAT_REFUND_LINE : REPEAT_SEEN_LINE;
  const followKind =
    handling === "REFUND_REQUEST" ? "REFUND_REQUESTED" : "ACKNOWLEDGED";
  await client.query(
    `INSERT INTO byrdview.follow_through
      (id, location_id, situation_id, kind, body, actor, created_at)
     VALUES ($1, $2, $3, $4, $5, 'VIRTUAL_GM', $6)`,
    [
      randomUUID(),
      input.locationId,
      input.situationId,
      followKind,
      line,
      input.at,
    ],
  );
  await client.query(
    `INSERT INTO byrdview.message (id, situation_id, speaker, body, at)
     VALUES ($1, $2, 'MANAGER', $3, $4)`,
    [randomUUID(), input.situationId, line, input.at],
  );
  await audit(client, input.locationId, "VIRTUAL_GM", "repeat_handling", {
    situationId: input.situationId,
    handling,
    verified: false,
    refundPosted: false,
  });
}

async function issueChallenge(
  client: Pool | PoolClient,
  locationId: string,
  visitorId: string,
) {
  const open = await client.query<{ code: string }>(
    `SELECT code FROM byrdview.visitor_challenge
      WHERE visitor_id = $1 AND location_id = $2
        AND used_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC
      LIMIT 1`,
    [visitorId, locationId],
  );
  const current = open.rows[0]?.code;
  if (current) return current;
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await client.query(
    `INSERT INTO byrdview.visitor_challenge
      (id, visitor_id, location_id, code, expires_at)
     VALUES ($1, $2, $3, $4, now() + interval '10 minutes')`,
    [randomUUID(), visitorId, locationId, code],
  );
  const phone = await client.query<{ last4: string }>(
    `SELECT right(phone, 4) AS last4 FROM byrdview.visitor WHERE id = $1`,
    [visitorId],
  );
  await queueOutbox(client, {
    locationId,
    channel: "TEXT",
    audience: "CUSTOMER",
    to: `Phone ending ${phone.rows[0]?.last4 ?? "----"}`,
    kind: "RETURN_CODE",
    body: "Your return code for this store. It expires in 10 minutes. This text was not sent.",
    secret: code,
  });
  return code;
}

function oneTimePassword() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = randomBytes(16);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

async function standingOf(
  client: Pool | PoolClient,
  locationId: string,
  visitorId: string,
  now = Date.now(),
) {
  const rows = await client.query<{
    name: string;
    registered_at: Date | null;
    last_door: Date | null;
  }>(
    `SELECT v.name,
            s.registered_at,
            (SELECT max(d.created_at)
               FROM byrdview.door_recognition d
              WHERE d.visitor_id = v.id AND d.location_id = $2) AS last_door
       FROM byrdview.visitor v
       LEFT JOIN byrdview.visitor_store s
         ON s.visitor_id = v.id AND s.location_id = $2
      WHERE v.id = $1`,
    [visitorId, locationId],
  );
  const row = rows.rows[0];
  if (!row) return null;
  if (!row.registered_at) {
    return {
      name: row.name,
      door: "needed" as const,
      lockMoved: false as const,
    };
  }
  return {
    name: row.name,
    door: doorStanding({
      registeredAt: row.registered_at.getTime(),
      lastDoorAt: row.last_door ? row.last_door.getTime() : null,
      now,
    }),
    lockMoved: false as const,
  };
}

const WRITABLE_QUESTIONS = new Set([
  "Q01",
  "Q02",
  "Q03",
  "Q04",
  "Q05",
  "Q06",
  "Q07",
  "Q08",
  "Q09",
  "Q10",
  "Q11",
  "Q12",
  "Q13",
  "Q14",
  "Q15",
  "Q16",
  "Q17",
  "Q18",
  "Q19",
  "Q20",
  "Q21",
  "Q22",
  "Q23",
  "R-APPROVER",
  "R-NOTICES",
  "R-OFF",
  "R-VALUE",
]);

const GUIDE_DEFAULTS = {
  Q21: "Prices are posted in the store. This page does not quote a price until you save one.",
  Q22: "Pets, food, smoking, children, Wi-Fi, and the restroom are not listed until you save them.",
  Q23: "Use the name on the machine. This page does not add cycle instructions until you save them.",
} as const;

function storeGuides(notes: Record<string, string>) {
  return {
    price: notes.Q21 || GUIDE_DEFAULTS.Q21,
    amenities: notes.Q22 || GUIDE_DEFAULTS.Q22,
    machineUse: notes.Q23 || GUIDE_DEFAULTS.Q23,
  };
}

function notesOf(value: unknown): Record<string, string> {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw) as unknown;
    } catch {
      return {};
    }
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const notes: Record<string, string> = {};
  for (const [key, item] of Object.entries(raw)) {
    if (
      WRITABLE_QUESTIONS.has(key) &&
      typeof item === "string" &&
      item.length > 0 &&
      item.length <= 240
    )
      notes[key] = item;
  }
  return notes;
}

function questionNote(value: unknown) {
  if (typeof value !== "object" || value === null)
    throw new StoreError("BAD_SETTINGS");
  const code = "code" in value && typeof value.code === "string" ? value.code : "";
  const text =
    "text" in value && typeof value.text === "string"
      ? value.text.replace(/\s+/g, " ").trim()
      : "";
  if (!WRITABLE_QUESTIONS.has(code) || text.length > 240)
    throw new StoreError("BAD_SETTINGS");
  return { code, text };
}

function spanLabel(from: Date, to: Date) {
  const minutes = Math.max(0, Math.floor((to.getTime() - from.getTime()) / 60000));
  if (minutes < 60) return minutes === 1 ? "1 minute" : `${minutes} minutes`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return hours === 1 ? "1 hour" : `${hours} hours`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day" : `${days} days`;
}

const SITUATION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertSituationId(id: string) {
  if (!SITUATION_ID.test(id)) throw new StoreError("BAD_ID");
}

function requestedCents(body: string) {
  const match = body.match(/\$(\d+\.\d{2})/);
  if (!match) return null;
  return Math.round(Number(match[1]) * 100);
}

const INSIGHT_KINDS: Readonly<Record<string, string>> = {
  WILL_NOT_START: "It did not start",
  CARD_NO_START: "Card, and it did not start",
  WET_FLOOR: "Wet floor",
  ACCESS_HELP: "Could not get in",
};

async function readInsights(client: PoolClient, locationId: string) {
  const now = new Date();
  const open = await client.query<{ title: string; opened_at: Date }>(
    `SELECT title, opened_at
       FROM byrdview.situation
      WHERE location_id = $1 AND status = 'OPEN'
      ORDER BY opened_at ASC
      LIMIT 8`,
    [locationId],
  );
  const openCount = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM byrdview.situation
      WHERE location_id = $1 AND status = 'OPEN'`,
    [locationId],
  );
  const olderThanDay = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM byrdview.situation
      WHERE location_id = $1
        AND status = 'OPEN'
        AND opened_at < now() - interval '1 day'`,
    [locationId],
  );
  const closedOwner = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM byrdview.situation
      WHERE location_id = $1 AND status = 'CLOSED' AND closed_by = 'OWNER'`,
    [locationId],
  );
  const closedGm = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM byrdview.situation
      WHERE location_id = $1 AND status = 'CLOSED' AND closed_by = 'VIRTUAL_GM'`,
    [locationId],
  );
  const reachedOwner = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM byrdview.situation
      WHERE location_id = $1 AND route = 'OWNER'`,
    [locationId],
  );
  const toldToCall = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM byrdview.situation
      WHERE location_id = $1 AND kind = 'ACCESS_HELP'`,
    [locationId],
  );
  const refunds = await client.query<{ body: string }>(
    `SELECT body FROM byrdview.follow_through
      WHERE location_id = $1 AND kind = 'REFUND_REQUESTED'`,
    [locationId],
  );
  const requestedRows = refunds.rows.map((row) => requestedCents(row.body));
  const requested = requestedRows.reduce<number>(
    (sum, cents) => sum + (cents ?? 0),
    0,
  );
  const refundAmountUnknown = requestedRows.filter((cents) => cents == null).length;
  const kinds = await client.query<{
    kind: string;
    recent: number;
    previous: number;
  }>(
    `SELECT kind,
            count(*) FILTER (WHERE opened_at > now() - interval '7 days')::int AS recent,
            count(*) FILTER (
              WHERE opened_at <= now() - interval '7 days'
                AND opened_at > now() - interval '14 days'
            )::int AS previous
       FROM byrdview.situation
      WHERE location_id = $1 AND source = 'CUSTOM'
      GROUP BY kind`,
    [locationId],
  );
  const kindRows = new Map(kinds.rows.map((row) => [row.kind, row]));
  const repeats = await client.query<{
    name: string;
    last4: string;
    requests: number;
  }>(
    `SELECT v.name, right(v.phone, 4) AS last4, count(*)::int AS requests
       FROM byrdview.follow_through f
       JOIN byrdview.situation s ON s.id = f.situation_id
       JOIN byrdview.visitor v ON v.id = s.visitor_id
      WHERE f.location_id = $1 AND f.kind = 'REFUND_REQUESTED'
      GROUP BY v.id, v.name, v.phone
      HAVING count(*) >= 2
      ORDER BY count(*) DESC, v.name
      LIMIT 20`,
    [locationId],
  );
  return {
    moneySentCents: 0 as const,
    callsPlaced: 0 as const,
    openCount: openCount.rows[0]?.n ?? 0,
    openLongerThanADay: olderThanDay.rows[0]?.n ?? 0,
    oldestOpen: open.rows.map((row) => ({
      title: row.title,
      openFor: spanLabel(row.opened_at, now),
    })),
    closedByOwner: closedOwner.rows[0]?.n ?? 0,
    closedByVirtualGm: closedGm.rows[0]?.n ?? 0,
    closedByService: 0 as const,
    reachedOwner: reachedOwner.rows[0]?.n ?? 0,
    toldToCall: toldToCall.rows[0]?.n ?? 0,
    refundRequests: refunds.rows.length,
    refundRequestedCents: requested,
    refundAmountUnknown,
    kinds: Object.entries(INSIGHT_KINDS).map(([kind, label]) => ({
      label,
      recent: kindRows.get(kind)?.recent ?? 0,
      previous: kindRows.get(kind)?.previous ?? 0,
    })),
    repeatRefunds: repeats.rows.map((row) => ({
      name: row.name,
      last4: row.last4,
      requests: row.requests,
    })),
  };
}

function settingsOf(row: LocationRow): OwnerSettings {
  return {
    storeOpen: row.store_open,
    markUnavailableAllowed: row.mark_unavailable_allowed,
    creditLimitCents: row.credit_limit_cents,
    hoursEnabled: row.hours_enabled,
    openMinute: row.open_minute,
    closeMinute: row.close_minute,
    timezone: row.timezone,
    quietStartMinute: row.quiet_start_minute,
    quietEndMinute: row.quiet_end_minute,
    openedForBusiness: row.opened_for_business === true,
  };
}

function toDef(row: ProblemRow): ProblemDef {
  return {
    code: row.code,
    source: row.source,
    title: row.title,
    summary: row.summary,
    customerFacing: row.customer_facing,
    selfAction: row.self_action,
    safety: row.safety,
    wait: row.wait,
    system: row.system,
  };
}

function toView(row: ProblemRow): ProblemView {
  return {
    ...toDef(row),
    addedBy: row.added_name,
    enabled: row.enabled ?? false,
    path: row.path ?? "OWNER",
    locked: row.safety,
  };
}

/** The next step shown on a report as its refund request moves along. */
async function setRefundSteps(
  client: PoolClient,
  situationId: string,
  steps: readonly string[],
) {
  await client.query(
    `UPDATE byrdview.situation SET steps = $2::jsonb
      WHERE id = $1 AND status = 'OPEN'`,
    [situationId, JSON.stringify(steps)],
  );
}

/** What the customer is told when a person records the request as submitted. */
const REFUND_SUBMITTED_LINE =
  "Your refund request was submitted. No money has been sent.";

function mapSituation(row: SituationRow): Situation {
  return {
    id: row.id,
    key: row.dedupe_key,
    source: row.source,
    kind: row.kind,
    subject: row.subject,
    title: row.title,
    reason: row.reason,
    steps: asSteps(row.steps),
    route: row.route,
    status: row.status,
    machineId: row.machine_id,
    machineName: row.machine_name,
    fault: row.kind,
    action: row.action,
    openedAt: row.opened_at.toISOString(),
    closedAt: row.closed_at ? row.closed_at.toISOString() : null,
    customerPath: row.customer_token ? `/desk/${row.id}` : null,
    customerName: row.visitor_name ?? null,
    customerPhoneLast4: row.visitor_phone_last4 ?? null,
    resolutionNote: row.resolution_note,
    nextStep: nextStepLine(row.route, row.last_speaker ?? null),
    priority:
      row.priority === "P0" ||
      row.priority === "P1" ||
      row.priority === "P2" ||
      row.priority === "P3"
        ? row.priority
        : priorityFor(row.kind),
    configRevision: row.config_revision ?? 1,
    // Where a refund request stands. None of these means money moved.
    refund: row.refund_request
      ? {
          request: row.refund_request,
          approved: row.refund_approved === true,
          submitted: row.refund_submitted === true,
        }
      : undefined,
    packet: row.packet_happened
      ? {
          happened: row.packet_happened,
          impact: row.packet_impact ?? "",
          did: row.packet_did ?? "",
          unknowns: row.packet_unknowns ?? "",
          options: row.packet_options ?? "",
          deadline:
            row.packet_deadline instanceof Date
              ? row.packet_deadline.toISOString()
              : "",
          ifNoResponse: row.packet_if_no ?? "",
          state: row.packet_state ?? "PENDING",
        }
      : undefined,
    workOrder: row.work_state
      ? {
          state: "UNKNOWN" as const,
          detail: row.work_detail ?? "",
          fallback: row.work_fallback ?? null,
          verifiedAt:
            row.work_verified instanceof Date
              ? row.work_verified.toISOString()
              : null,
          assignedTo: row.work_assigned_to ?? null,
          assignedPrincipal: row.work_assigned_principal ?? null,
          assignedBy: row.work_assigned_by ?? null,
          deadline:
            row.work_deadline instanceof Date
              ? row.work_deadline.toISOString()
              : null,
          acceptedAt:
            row.work_accepted_at instanceof Date
              ? row.work_accepted_at.toISOString()
              : null,
          acceptedBy: row.work_accepted_by ?? null,
          doneAt:
            row.work_done_at instanceof Date
              ? row.work_done_at.toISOString()
              : null,
          doneBy: row.work_done_by ?? null,
          doneNote: row.work_done_note ?? null,
          outcome:
            row.work_outcome === "DONE_CLAIMED" ||
            row.work_outcome === "COULD_NOT_FIX"
              ? row.work_outcome
              : null,
          evidence:
            row.work_evidence === "WAITING" ||
            row.work_evidence === "PASSED" ||
            row.work_evidence === "FAILED"
              ? row.work_evidence
              : "NONE",
          evidenceNote: row.work_evidence_note ?? null,
        }
      : undefined,
    vgm:
      row.vgm_state && row.vgm_agree
        ? {
            state: row.vgm_state,
            agreeLabel: row.vgm_agree,
            watchUntil:
              row.vgm_watch_until instanceof Date
                ? row.vgm_watch_until.toISOString()
                : null,
          }
        : undefined,
    journey:
      row.journey_unit &&
      row.journey_report &&
      row.journey_remedy &&
      row.journey_told &&
      row.journey_delivery
        ? {
            unit: row.journey_unit,
            customerReport: row.journey_report,
            remedy: row.journey_remedy,
            toldCustomer: row.journey_told,
            delivery: row.journey_delivery,
            closure: row.journey_closure ?? null,
          }
        : undefined,
  };
}

function nextStepLine(
  route: SituationRow["route"],
  lastSpeaker: string | null,
) {
  if (route === "OWNER") {
    return "Next step: you. Seeing this is not acceptance, and it does not close the report.";
  }
  if (route === "SELF") {
    return "Next step: the record on this desk. That is not a verified repair.";
  }
  if (lastSpeaker === "CUSTOMER") {
    return "Next step: the store replies. This is not in Needs you, and nothing is verified.";
  }
  return "Next step: the customer. Waiting on them does not close this, and nothing is verified.";
}

function mapNotice(row: NoticeRow): SetAside {
  return {
    id: row.id,
    key: row.dedupe_key,
    source: row.source,
    kind: row.kind,
    subject: row.subject,
    title: row.title,
    reason: row.reason,
    steps: asSteps(row.steps),
    route: "SET_ASIDE",
    at: row.created_at.toISOString(),
    promoteAt: row.promote_at ? row.promote_at.toISOString() : null,
  };
}

function asSteps(value: unknown): string[] {
  if (Array.isArray(value) && value.every((item) => typeof item === "string"))
    return value;
  return [];
}

function labelFor(
  problem: ProblemRow,
  subject: string,
  machineName: string | undefined,
) {
  // The camera's own name is passed in when a lookup found it. There is no
  // "floor camera": that was the simulated one.
  if (problem.code === "PERSON_PRESENT") return "A person on camera";
  if (problem.code === "BAD_ACTOR") return "Someone who does not belong";
  if (problem.code === "CAMERA_OFFLINE") return "A camera";
  if (problem.code === "UNMATCHED_BAG" || problem.source === "POS")
    return `Bag ${subject}`;
  if (machineName) return machineName;
  return subject;
}

const paddingVerifier = hashPassword("account-padding-not-a-secret");

function ceilingCents(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const cents = Math.round(value * 100);
  if (cents < 0 || cents > 1000) return null;
  return cents;
}

function chosenDesks(value: unknown) {
  const all = ["OWNER", "MANAGER", "SERVICE"] as const;
  if (!Array.isArray(value)) return [];
  return all.filter((desk) => value.includes(desk));
}

function accountError(error: unknown): never {
  if (error instanceof StoreError) throw error;
  const message = error instanceof Error ? error.message : "";
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "";
  if (code === "42883" || code === "3F000")
    throw new StoreError("ACCOUNT_PORT_ABSENT");
  if (message.includes("FB_ACCOUNT_EMAIL_IN_USE"))
    throw new StoreError("EMAIL_IN_USE");
  if (
    message.includes("FB_ACCOUNT_SLUG_IN_USE") ||
    message.includes("FB_ACCOUNT_STORE_EXISTS") ||
    code === "23505"
  )
    throw new StoreError("SLUG_IN_USE");
  if (message.includes("FB_ACCOUNT_")) throw new StoreError("BAD_ACCOUNT");
  throw error;
}

function slugTaken(error: unknown) {
  if (typeof error !== "object" || error === null) return false;
  const message = "message" in error ? String(error.message) : "";
  if (message.includes("FB_ACCOUNT_STORE_EXISTS")) return false;
  if (message.includes("FB_ACCOUNT_SLUG_IN_USE")) return true;
  return "code" in error && error.code === "23505";
}

async function insertConsoleStore(
  client: PoolClient,
  store: {
    id: string;
    slug: string;
    name: string;
    city: string;
    streetAddress?: string;
    codeHash: string;
    timezone?: string;
    openMinute?: number;
    closeMinute?: number;
    storeOpen?: boolean;
    creditLimitCents?: number | null;
    simulationAck?: boolean;
  },
) {
  await client.query(
    `INSERT INTO byrdview.location
      (id, slug, name, city, street_address, code_hash, store_open, mark_unavailable_allowed,
       credit_limit_cents, timezone, open_minute, close_minute, hours_enabled, public_id,
       simulation_ack)
     VALUES ($1,$2,$3,$4,$5,$6,$9,true,$10,$7,NULL,NULL,false,$8,$11)`,
    [
      store.id,
      store.slug,
      store.name,
      store.city,
      store.streetAddress ?? null,
      store.codeHash,
      store.timezone ?? "America/Chicago",
      randomBytes(8).toString("hex"),
      store.storeOpen ?? true,
      store.creditLimitCents ?? null,
      store.simulationAck ?? false,
    ],
  );
  for (const machine of MACHINES) {
    await client.query(
      `INSERT INTO byrdview.machine (location_id, id, name, kind, status)
       VALUES ($1, $2, $3, $4, 'AVAILABLE')`,
      [store.id, machine.id, machine.name, machine.kind],
    );
  }
  const problems = await client.query<{
    id: string;
    code: string;
    system: boolean;
    customer_facing: boolean;
    self_action: "MARK_UNAVAILABLE" | null;
  }>(
    "SELECT id, code, system, customer_facing, self_action FROM byrdview.problem",
  );
  for (const problem of problems.rows) {
    const path = problem.system
      ? defaultPath(problem.code)
      : problem.customer_facing
        ? "MANAGER"
        : problem.self_action
          ? "SELF"
          : "OWNER";
    await client.query(
      `INSERT INTO byrdview.selection
        (location_id, problem_id, enabled, path, customized)
       VALUES ($1, $2, $3, $4, $5)`,
      [store.id, problem.id, problem.system, path, !problem.system],
    );
  }
  await audit(client, store.id, "SYSTEM", "store_created", {
    slug: store.slug,
    name: store.name,
  });
}

function hashCode(code: string) {
  const salt = randomBytes(16);
  const hash = scryptSync(code, salt, 32);
  return `scrypt$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

function checkCode(code: string, stored: string) {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const actual = scryptSync(code, Buffer.from(salt, "base64url"), 32);
  const expected = Buffer.from(hash, "base64url");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}
