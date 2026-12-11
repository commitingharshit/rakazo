import { z } from "zod";
import { BOT_INSTRUCTIONS_MAX_LENGTH } from "./bot.js";

const soul = z.string().max(BOT_INSTRUCTIONS_MAX_LENGTH);
const revision = z.string().regex(/^[a-f0-9]{64}$/);
export const HermesProfileSchema = z.object({
  revision,
  soul,
  mcpServers: z
    .array(
      z.object({
        name: z.string(),
        enabled: z.boolean(),
        include: z.array(z.string()).nullable(),
        exclude: z.array(z.string()),
      }),
    )
    .default([]),
  toolsets: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      blocked: z.boolean(),
      rakazo: z.boolean(),
      telegram: z.boolean(),
    }),
  ),
});
export const HermesProfileEdit = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("soul"), revision, soul }),
  z.object({ kind: z.literal("toolset"), revision, id: z.string().max(128), blocked: z.boolean() }),
  z.object({
    kind: z.literal("mcp"),
    revision,
    name: z.string().min(1).max(128),
    enabled: z.boolean(),
    mode: z.enum(["all", "include", "exclude"]),
    patterns: z.array(z.string().trim().min(1).max(256)).max(200),
  }),
]);

export type HermesProfileEdit = z.infer<typeof HermesProfileEdit>;
