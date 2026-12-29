import { z } from "zod";
export const RuntimeConfigSchema = z
  .object({
    environment: z.enum(["local", "test"]),
    databaseUrl: z.string().startsWith("postgres://"),
    redisUrl: z.string().startsWith("redis://"),
    providerMode: z.literal("synthetic"),
    identityProviderMode: z.literal("synthetic"),
  })
  .strict();
export type RuntimeConfig = z.infer<typeof RuntimeConfigSchema>;
export const parseRuntimeConfig = (input: unknown): RuntimeConfig =>
  RuntimeConfigSchema.parse(input);
