import * as z from "zod";
import { BOT_NAME_MAX_LENGTH } from "./bot.js";

export const LinkHermesInput = z.object({
  name: z.string().trim().min(1).max(BOT_NAME_MAX_LENGTH),
  origin: z.url().max(2048),
  key: z.string().trim().min(1).max(4096),
  requestId: z.uuid(),
});

export type LinkHermesInput = z.infer<typeof LinkHermesInput>;
