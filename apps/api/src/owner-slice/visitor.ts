import { normalizeName } from "./accounts.js";

export const DOOR_WINDOW_MS = 12 * 60 * 60 * 1000;

export type DoorStanding = "registered" | "recognized" | "needed";

export type VisitorDraft = Readonly<{
  name: string;
  phone: string;
  email: string | null;
}>;

export function phoneDigits(value: unknown) {
  if (typeof value !== "string") return null;
  const digits = value.replace(/\D/g, "");
  const local =
    digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return /^[0-9]{10,15}$/.test(local) ? local : null;
}

export function parseVisitor(body: unknown): VisitorDraft | null {
  if (typeof body !== "object" || body === null) return null;
  const name = normalizeName("name" in body ? body.name : "");
  const phone = phoneDigits("phone" in body ? body.phone : "");
  if (!name || !phone) return null;
  const raw = "email" in body ? body.email : "";
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length > 120) return null;
  if (email.length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return { name, phone, email: email.length > 0 ? email : null };
}

export function doorStanding(input: {
  registeredAt: number;
  lastDoorAt: number | null;
  now: number;
}): DoorStanding {
  if (
    input.lastDoorAt !== null &&
    input.now - input.lastDoorAt < DOOR_WINDOW_MS
  ) {
    return "recognized";
  }
  if (
    input.lastDoorAt === null &&
    input.now - input.registeredAt < DOOR_WINDOW_MS
  ) {
    return "registered";
  }
  return "needed";
}

export function phoneLast4(phone: string) {
  return phone.slice(-4);
}
