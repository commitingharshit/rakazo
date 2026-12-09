import { z } from "zod";

const sessionSchema = z.object({
  object: z.literal("hermes.session"),
  session: z.object({ id: z.string().min(1) }),
});
const runSchema = z.object({ run_id: z.string().min(1) });
const statusSchema = z.object({
  run_id: z.string().min(1),
  status: z.string().min(1),
  session_id: z.string().optional(),
  output: z.string().optional(),
  error: z.string().optional(),
});

/** Publish only known failure categories. Gateway diagnostics can contain private data. */
export function hermesRunFailure(status: string, diagnostic?: string): string {
  if (/^(?:HTTP|Error code:)\s*429\b/i.test(diagnostic ?? "")) {
    return "The linked agent’s model provider has reached its usage limit. Try again later.";
  }
  if (/^(?:HTTP|Error code:)\s*40[13]\b/i.test(diagnostic ?? "")) {
    return "The linked agent’s model provider rejected its credentials or access. Check the model connection in Hermes.";
  }
  if (status === "timed_out") return "The linked agent timed out before replying.";
  if (["cancelled", "canceled", "interrupted", "stopped"].includes(status)) {
    return "The linked agent stopped before replying.";
  }
  return "The linked agent ended the run without a reply. Check the Hermes gateway logs.";
}

class HermesHttpError extends Error {
  constructor(readonly status: number) {
    super(`Hermes gateway returned HTTP ${status}.`);
  }
}

export function configuredHermesOrigins(value = process.env.HERMES_AGENT_ALLOWED_ORIGINS ?? "") {
  const origins = new Set<string>();
  for (const entry of value.split(",")) {
    const origin = URL.parse(entry.trim());
    if (origin && isHermesOrigin(origin)) origins.add(origin.origin);
  }
  return [...origins];
}

function isHermesOrigin(url: URL) {
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  return (
    (url.protocol === "https:" || (url.protocol === "http:" && loopback)) &&
    !url.username &&
    !url.password &&
    url.href === `${url.origin}/`
  );
}

/** The endpoint must come from an authorized server-side connection, never a chat message. */
export function hermesTransport({
  origin,
  key,
  fetcher = fetch,
}: {
  origin: string;
  key: string;
  fetcher?: typeof fetch;
}) {
  const endpoint = new URL(origin);
  if (!isHermesOrigin(endpoint) || !key.trim()) {
    throw new Error("Hermes requires a private HTTPS endpoint or a local HTTP gateway and a key.");
  }

  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    input?: unknown,
    operation?: string,
  ) {
    const headers = new Headers({ Authorization: `Bearer ${key}` });
    if (input !== undefined) headers.set("Content-Type", "application/json");
    if (operation) headers.set("Idempotency-Key", operation);
    const response = await fetcher(new URL(path, endpoint), {
      method: input === undefined ? "GET" : "POST",
      headers,
      body: input === undefined ? undefined : JSON.stringify(input),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new HermesHttpError(response.status);
    }
    const result = schema.safeParse(await response.json());
    if (!result.success) throw new Error("Hermes gateway returned an invalid response.");
    return result.data;
  }

  return {
    async checkCapabilities() {
      const { features } = await request(
        "/v1/capabilities",
        z.object({
          features: z.object({
            session_resources: z.literal(true),
            run_submission: z.literal(true),
            run_status: z.literal(true),
            run_stop: z.literal(true),
            runs_idempotency: z.union([
              z.literal(true),
              z.object({ supported: z.literal(true), durable: z.literal(true) }),
            ]),
          }),
        }),
      );
      return features;
    },
    // The caller persists this app-generated session ID before remote I/O. A retry
    // after losing the create response must resolve the same session.
    async createSession(id: string, title: string) {
      const result = await request("/api/sessions", sessionSchema, { id, title }).catch(
        (error: unknown) => {
          if (!(error instanceof HermesHttpError) || error.status !== 409) throw error;
          return request(`/api/sessions/${encodeURIComponent(id)}`, sessionSchema);
        },
      );
      if (result.session.id !== id) throw new Error("Hermes returned a different session.");
      return result.session;
    },
    submitTurn(sessionId: string, input: string, operation: string) {
      if (!operation.trim()) throw new Error("A Hermes turn requires an operation ID.");
      return request("/v1/runs", runSchema, { session_id: sessionId, input }, operation);
    },
    async runStatus(runId: string) {
      const result = await request(`/v1/runs/${encodeURIComponent(runId)}`, statusSchema);
      if (result.run_id !== runId) throw new Error("Hermes returned a different run.");
      return result;
    },
    async stopRun(runId: string) {
      const result = await request(`/v1/runs/${encodeURIComponent(runId)}/stop`, statusSchema, {});
      if (result.run_id !== runId) throw new Error("Hermes returned a different run.");
      return result;
    },
  };
}
