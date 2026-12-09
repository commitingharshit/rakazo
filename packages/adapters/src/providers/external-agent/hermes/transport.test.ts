import { expect, it } from "vitest";
import { hermesTransport } from "./transport.js";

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
      if (path === "/api/sessions") return Response.json({ id: "session-a" }, { status: 201 });
      if (path === "/v1/runs") {
        submissions.push({
          body: await request.json(),
          operation: request.headers.get("Idempotency-Key"),
        });
        return Response.json({ run_id: "run-a" }, { status: 202 });
      }
      expect(path).toBe("/v1/runs/run-a");
      return Response.json({ status: "completed", session_id: "session-a", output: "Hello" });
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
