export type Handling = "REFUND_REQUEST" | "SEEN";

export const REPEAT_REFUND_LINE =
  "A person already requested this refund for this machine. The Virtual GM repeated that request. A person still has to submit it in the laundry portal. This is not a refund and not a verified outcome.";

export const REPEAT_SEEN_LINE =
  "A person already handled this same report. The Virtual GM repeated that it was seen. The outcome is not verified, and no refund was sent.";

export function repeatHandling(input: {
  taught: number;
  kind: string;
  handling: Handling;
  machineId: string | null;
}): Handling | null {
  if (input.taught < 1) return null;
  if (input.handling === "REFUND_REQUEST") {
    return input.kind === "CARD_NO_START" && input.machineId
      ? "REFUND_REQUEST"
      : null;
  }
  if (input.kind === "CARD_NO_START") return null;
  return input.machineId ? "SEEN" : null;
}

export function chooseRepeat(
  rows: readonly { handling: Handling; taught: number }[],
  kind: string,
  machineId: string | null,
): Handling | null {
  const refund = rows.find((row) => row.handling === "REFUND_REQUEST");
  if (refund) {
    const repeated = repeatHandling({
      taught: refund.taught,
      kind,
      handling: "REFUND_REQUEST",
      machineId,
    });
    if (repeated) return repeated;
  }
  const seen = rows.find((row) => row.handling === "SEEN");
  if (!seen) return null;
  return repeatHandling({
    taught: seen.taught,
    kind,
    handling: "SEEN",
    machineId,
  });
}
