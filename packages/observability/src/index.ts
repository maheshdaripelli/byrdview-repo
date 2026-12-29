export type Observation = Readonly<{
  correlationId: string;
  state: "SYNTHETIC" | "GAP";
}>;
export const observeSynthetic = (correlationId: string): Observation => ({
  correlationId,
  state: "SYNTHETIC",
});
