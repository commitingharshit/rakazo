import { z } from "zod";

const sessionSchema = z.object({ id: z.string().min(1) });
const runSchema = z.object({ run_id: z.string().min(1) });
const statusSchema = z.object({
  status: z.string().min(1),
  session_id: z.string().optional(),
  output: z.string().optional(),
});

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
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (
    (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && loopback)) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.href !== `${endpoint.origin}/` ||
    !key.trim()
  ) {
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
      throw new Error(`Hermes gateway returned HTTP ${response.status}.`);
    }
    const result = schema.safeParse(await response.json());
    if (!result.success) throw new Error("Hermes gateway returned an invalid response.");
    return result.data;
  }

  return {
    createSession(id: string, title: string) {
      return request("/api/sessions", sessionSchema, { id, title });
    },
    submitTurn(sessionId: string, input: string, operation: string) {
      if (!operation.trim()) throw new Error("A Hermes turn requires an operation ID.");
      return request("/v1/runs", runSchema, { session_id: sessionId, input }, operation);
    },
    runStatus(runId: string) {
      return request(`/v1/runs/${encodeURIComponent(runId)}`, statusSchema);
    },
  };
}
