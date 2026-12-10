import { z } from "zod";
import { BOT_INSTRUCTIONS_MAX_LENGTH } from "./bot.js";

const soul = z.string().max(BOT_INSTRUCTIONS_MAX_LENGTH);
const revision = z.string().regex(/^[a-f0-9]{64}$/);
export const HermesProfileSchema = z.object({
  revision,
  soul,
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
]);

export type HermesProfileEdit = z.infer<typeof HermesProfileEdit>;
