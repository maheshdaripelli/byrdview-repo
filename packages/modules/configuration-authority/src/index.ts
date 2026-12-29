export type ConfigurationDraftCommand = Readonly<{
  tenantId: string;
  locationId: string | null;
  actorPrincipalId: string;
  actorAssignmentId: string;
  correlationId: string;
  syntheticEvidenceReplayHash: string;
}>;
export type ConfigurationDraftReceipt = Readonly<{
  configurationRevisionId: string;
  configurationStateEventId: string;
  revisionNumber: bigint;
  platformControlEpoch: bigint;
  platformControlState: string;
  platformControlReferenceHash: string;
  recordedAt: string;
}>;
export const moduleBoundary = Object.freeze({
  name: "configuration-authority",
  phase: "UNIT3_S3_LOCAL_SYNTHETIC_ONLY" as const,
});
