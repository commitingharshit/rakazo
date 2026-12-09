import { expect, it } from "vitest";
import { hermesRunFailure, hermesTransport } from "./transport.js";

it("keeps the Hermes session and operation identity across retry", async () => {
  const submissions: Array<{ body: unknown; operation: string | null }> = [];
  const transport = hermesTransport({
    origin: "http://127.0.0.1:1234",
    key: "fixture-key",
    fetcher: async (url, init) => {
      const request = new Request(url, init);
      expect(request.headers.get("Authorization")).toBe("Bearer fixture-key");
      expect(request.redirect).toBe("error");
      const path = new URL(request.url).pathname;
      if (path === "/api/sessions")
        return Response.json(
          { object: "hermes.session", session: { id: "session-a" } },
          { status: 201 },
        );
      if (path === "/v1/runs") {
        submissions.push({
          body: await request.json(),
          operation: request.headers.get("Idempotency-Key"),
        });
        return Response.json({ run_id: "run-a" }, { status: 202 });
      }
      expect(path).toBe("/v1/runs/run-a");
      return Response.json({
        run_id: "run-a",
        status: "completed",
        session_id: "session-a",
        output: "Hello",
      });
    },
  });

  const session = await transport.createSession("session-a", "Fixture");
  const first = await transport.submitTurn(session.id, "Hello", "message-a");
  const replay = await transport.submitTurn(session.id, "Hello", "message-a");
  expect(replay).toEqual(first);
  expect(submissions).toEqual(
    Array.from({ length: 2 }, () => ({
      body: { session_id: "session-a", input: "Hello" },
      operation: "message-a",
    })),
  );
  await expect(transport.runStatus(first.run_id)).resolves.toEqual({
    run_id: "run-a",
    status: "completed",
    session_id: "session-a",
    output: "Hello",
  });
});

it("requires encrypted transport outside loopback and omits upstream error bodies", async () => {
  expect(() => hermesTransport({ origin: "http://hermes.example", key: "fixture-key" })).toThrow();
  const transport = hermesTransport({
    origin: "https://hermes.example",
    key: "fixture-key",
    fetcher: async () => new Response("upstream private detail", { status: 403 }),
  });
  await expect(transport.runStatus("run-a")).rejects.toThrow(
    /^Hermes gateway returned HTTP 403\.$/,
  );
});

it("recovers a lost session receipt and stops only the specified run", async () => {
  const calls: string[] = [];
  const transport = hermesTransport({
    origin: "http://127.0.0.1:1234",
    key: "fixture-key",
    fetcher: async (url, init) => {
      const request = new Request(url, init);
      const path = new URL(request.url).pathname;
      calls.push(`${request.method} ${path}`);
      if (path === "/api/sessions") return new Response(null, { status: 409 });
      if (path === "/api/sessions/session-a") {
        return Response.json({ object: "hermes.session", session: { id: "session-a" } });
      }
      return Response.json({ run_id: "run-a", status: "stopping" });
    },
  });
  await expect(transport.createSession("session-a", "Fixture")).resolves.toEqual({
    id: "session-a",
  });
  await expect(transport.stopRun("run-a")).resolves.toEqual({
    run_id: "run-a",
    status: "stopping",
  });
  expect(calls).toEqual([
    "POST /api/sessions",
    "GET /api/sessions/session-a",
    "POST /v1/runs/run-a/stop",
  ]);
});

it("classifies provider failures without exposing gateway diagnostics", async () => {
  const transport = hermesTransport({
    origin: "https://hermes.example",
    key: "fixture-key",
    fetcher: async () =>
      Response.json({
        run_id: "run-a",
        status: "failed",
        error: "HTTP 429: private gateway diagnostic",
      }),
  });
  const failed = await transport.runStatus("run-a");
  expect(hermesRunFailure(failed.status, failed.error)).toContain("usage limit");
  expect(hermesRunFailure("failed", "HTTP 401: key expired")).toContain("rejected its credentials");
  expect(hermesRunFailure("timed_out")).toContain("timed out");
  expect(hermesRunFailure("failed", "private gateway diagnostic")).not.toContain("private");
});
