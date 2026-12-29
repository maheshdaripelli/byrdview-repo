/** Duty product types. These are not Unit 2–8 kernel types. */

export type MachineKind = "WASHER" | "DRYER";
export type MachineStatus = "AVAILABLE" | "UNAVAILABLE";
export type SituationStatus = "OPEN" | "CLOSED";
export type EventSource = "MACHINE" | "POS" | "CAMERA" | "CUSTOM";
export type SystemKind =
  | "WILL_NOT_START"
  | "READER_FLICKER"
  | "CARD_NO_START"
  | "UNMATCHED_BAG"
  | "PERSON_PRESENT"
  | "BAD_ACTOR"
  | "CAMERA_OFFLINE";
export type Path = "SET_ASIDE" | "SELF" | "MANAGER" | "OWNER";
export type Route = Path;
export type Wait = "NONE" | "SHORT" | "LONG" | "WHILE_OPEN";
export type TalkState =
  "AWAITING" | "CLARIFY" | "RESOLVED" | "ESCALATED" | "CLOSED";

export type IncomingEvent = Readonly<{
  source: EventSource;
  kind: string;
  subject: string;
}>;

export type OwnerSettings = Readonly<{
  storeOpen: boolean;
  markUnavailableAllowed: boolean;
  creditLimitCents: number | null;
  hoursEnabled: boolean;
  openMinute: number | null;
  closeMinute: number | null;
  timezone: string;
  quietStartMinute: number | null;
  quietEndMinute: number | null;
  openedForBusiness: boolean;
}>;

export type Machine = Readonly<{
  id: string;
  name: string;
  kind: MachineKind;
  status: MachineStatus;
  reporters?: number;
  weekReports?: number;
}>;

export type Situation = Readonly<{
  id: string;
  key: string;
  source: EventSource;
  kind: string;
  subject: string;
  title: string;
  reason: string;
  steps: readonly string[];
  route: "SELF" | "MANAGER" | "OWNER";
  status: SituationStatus;
  machineId: string | null;
  machineName: string | null;
  fault: string;
  action: "MARK_UNAVAILABLE" | "NONE";
  openedAt: string;
  closedAt: string | null;
  customerPath: string | null;
  customerName: string | null;
  customerPhoneLast4: string | null;
  resolutionNote: string | null;
  nextStep?: string;
  vgm?: {
    state: "PROPOSED" | "AGREED" | "DECLINED" | "WATCHING";
    agreeLabel: string;
    watchUntil: string | null;
  };
  journey?: {
    unit: "ACCESS" | "HELP" | "REPORT" | "REMEDY" | "FOLLOW";
    customerReport: string;
    remedy: "NONE" | "PENDING";
    toldCustomer: string;
    delivery: "NOT_SENT";
    closure: string | null;
  };
  priority?: "P0" | "P1" | "P2" | "P3";
  configRevision?: number;
  /** Where a refund request stands. No money is sent by any of these. */
  refund?: {
    request: string;
    approved: boolean;
    submitted: boolean;
  };
  packet?: {
    happened: string;
    impact: string;
    did: string;
    unknowns: string;
    options: string;
    deadline: string;
    ifNoResponse: string;
    state: string;
  };
  workOrder?: {
    state: "UNKNOWN";
    detail: string;
    fallback: string | null;
    verifiedAt: string | null;
    /** Who the work is assigned to on this desk. Nobody was sent. */
    assignedTo: string | null;
    assignedPrincipal: string | null;
    assignedBy: string | null;
    deadline: string | null;
    acceptedAt: string | null;
    acceptedBy: string | null;
    doneAt: string | null;
    doneBy: string | null;
    doneNote: string | null;
    outcome: "DONE_CLAIMED" | "COULD_NOT_FIX" | null;
    evidence: "NONE" | "WAITING" | "PASSED" | "FAILED";
    evidenceNote: string | null;
  };
}>;

export type SetAside = Readonly<{
  id: string;
  key: string;
  source: EventSource;
  kind: string;
  subject: string;
  title: string;
  reason: string;
  steps: readonly string[];
  route: "SET_ASIDE";
  at: string;
  promoteAt: string | null;
}>;

export type ProblemView = Readonly<{
  code: string;
  source: EventSource;
  title: string;
  summary: string;
  customerFacing: boolean;
  selfAction: "MARK_UNAVAILABLE" | null;
  safety: boolean;
  wait: Wait;
  system: boolean;
  addedBy: string | null;
  enabled: boolean;
  path: Path;
  locked: boolean;
}>;

export type ProblemDef = Omit<
  ProblemView,
  "addedBy" | "enabled" | "path" | "locked"
>;

export type StoreSnapshot = Readonly<{
  company: "FreeByrd";
  store: Readonly<{
    id: string;
    name: string;
    city: string;
    slug?: string;
    publicId?: string;
  }>;
  settings: OwnerSettings;
  readiness?: readonly {
    order: number;
    stage: string;
    recorded: boolean;
    detail: string;
  }[];
  questionNotes?: Readonly<Record<string, string>>;
  machines: readonly Machine[];
  situations: readonly Situation[];
  closedOlder?: number;
  setAside: readonly SetAside[];
  returnChecks?: readonly {
    phoneLast4: string;
    code: string;
    expiresAt: string;
  }[];
  morning?: {
    openIssues: number;
    newSinceYesterday: number;
    watching: number;
    staleMachines: readonly string[];
    signalNote: string;
    pulseDue: boolean;
  };
}>;

export type AcceptResult = Readonly<{
  created: boolean;
  route: Route;
  situation: Situation | null;
  notice: SetAside | null;
}>;

export type TalkMessage = Readonly<{
  speaker: "MANAGER" | "CUSTOMER" | "CUSTOMER_SERVICE" | "OWNER";
  body: string;
  at: string;
}>;

export type TalkView = Readonly<{
  title: string;
  state: TalkState;
  messages: readonly TalkMessage[];
  closed: boolean;
  record?: Readonly<{
    issue: string;
    nextStep: string;
    verifiedFact: string;
    remedy: string;
    delivery: string;
    acknowledgement: string;
    resolution: string;
    closure: string;
  }>;
}>;

export type Choice = Readonly<{ enabled: boolean; path: Path }>;

export type NewProblem = Readonly<{
  title: string;
  summary: string;
  source: EventSource;
  customerFacing: boolean;
  selfAction: "MARK_UNAVAILABLE" | null;
}>;

export class StoreError extends Error {
  constructor(
    readonly code:
      | "UNKNOWN_MACHINE"
      | "UNKNOWN_SITUATION"
      | "UNKNOWN_EVENT"
      | "BAD_SETTINGS"
      | "BAD_ID"
      | "BAD_CONTENT"
      | "INVALID_AMOUNT"
      | "OVER_CEILING"
      | "NOT_ELIGIBLE"
      | "NO_THREAD"
      | "BAD_REPLY"
      | "BAD_ACCOUNT"
      | "EMAIL_IN_USE"
      | "SLUG_IN_USE"
      | "NAME_IN_USE"
      | "ACCOUNT_PORT_ABSENT"
      | "EXPIRED"
      | "AUTHORITY_CHANGED"
      | "NOT_APPROVED"
      | "F1_REQUIRED"
      | "SAFETY_LOCKED"
      | "HAS_OPEN_WORK"
      | "TOO_MANY",
  ) {
    super(code);
  }
}
