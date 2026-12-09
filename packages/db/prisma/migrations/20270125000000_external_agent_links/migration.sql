-- Additive: native chats have no external-agent rows.
-- CreateTable
CREATE TABLE "external_agent_links" (
    "botId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "secretId" TEXT,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "external_agent_links_pkey" PRIMARY KEY ("botId")
);

-- CreateTable
CREATE TABLE "external_agent_sessions" (
    "threadId" TEXT NOT NULL,
    "linkBotId" TEXT NOT NULL,
    "remoteSessionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "external_agent_sessions_pkey" PRIMARY KEY ("threadId")
);

-- CreateTable
CREATE TABLE "external_agent_turns" (
    "runId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "remoteRunId" TEXT,

    CONSTRAINT "external_agent_turns_pkey" PRIMARY KEY ("runId")
);

-- CreateIndex
CREATE INDEX "external_agent_links_secretId_idx" ON "external_agent_links"("secretId");

-- CreateIndex
CREATE UNIQUE INDEX "external_agent_sessions_linkBotId_remoteSessionId_key" ON "external_agent_sessions"("linkBotId", "remoteSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "external_agent_turns_threadId_remoteRunId_key" ON "external_agent_turns"("threadId", "remoteRunId");

-- AddForeignKey
ALTER TABLE "external_agent_links" ADD CONSTRAINT "external_agent_links_botId_fkey" FOREIGN KEY ("botId") REFERENCES "bots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_agent_links" ADD CONSTRAINT "external_agent_links_secretId_fkey" FOREIGN KEY ("secretId") REFERENCES "secrets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_agent_sessions" ADD CONSTRAINT "external_agent_sessions_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_agent_sessions" ADD CONSTRAINT "external_agent_sessions_linkBotId_fkey" FOREIGN KEY ("linkBotId") REFERENCES "external_agent_links"("botId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_agent_turns" ADD CONSTRAINT "external_agent_turns_runId_fkey" FOREIGN KEY ("runId") REFERENCES "runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_agent_turns" ADD CONSTRAINT "external_agent_turns_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "external_agent_sessions"("threadId") ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakazo_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE
            ON "external_agent_links", "external_agent_sessions", "external_agent_turns"
            TO rakazo_app;
    END IF;
END $$;

ALTER TABLE "external_agent_links" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "external_agent_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "external_agent_turns" ENABLE ROW LEVEL SECURITY;

-- Readers must detect a linked bot even when only its owner may send to the gateway.
CREATE POLICY "external_agent_links_read" ON "external_agent_links" FOR SELECT USING (
    EXISTS (
        SELECT 1 FROM "bots" b
        WHERE b."id" = "external_agent_links"."botId"
          AND b."spaceId" = NULLIF(current_setting('app.space_id', true), '')
    )
);
CREATE POLICY "external_agent_links_owner" ON "external_agent_links" USING (
    EXISTS (
        SELECT 1 FROM "bots" b
        WHERE b."id" = "external_agent_links"."botId"
          AND b."spaceId" = NULLIF(current_setting('app.space_id', true), '')
          AND b."userId" = NULLIF(current_setting('app.user_id', true), '')
          AND (
              "external_agent_links"."secretId" IS NULL OR EXISTS (
                  SELECT 1 FROM "secrets" s
                  WHERE s."id" = "external_agent_links"."secretId"
                    AND s."spaceId" = b."spaceId" AND s."userId" = b."userId"
              )
          )
    )
);
CREATE POLICY "external_agent_links_system" ON "external_agent_links"
    USING ((SELECT app_rls_bypass()));

CREATE POLICY "external_agent_sessions_owner" ON "external_agent_sessions" USING (
    EXISTS (
        SELECT 1 FROM "threads" t JOIN "bots" b ON b."id" = t."memberBotId"
        WHERE t."id" = "external_agent_sessions"."threadId"
          AND b."id" = "external_agent_sessions"."linkBotId"
          AND b."spaceId" = t."spaceId"
          AND t."spaceId" = NULLIF(current_setting('app.space_id', true), '')
          AND t."memberUserId" = b."userId"
          AND t."userId" = b."userId"
          AND b."userId" = NULLIF(current_setting('app.user_id', true), '')
    )
);
CREATE POLICY "external_agent_sessions_system" ON "external_agent_sessions"
    USING ((SELECT app_rls_bypass()));

CREATE POLICY "external_agent_turns_owner" ON "external_agent_turns" USING (
    EXISTS (
        SELECT 1 FROM "runs" r
        JOIN "external_agent_sessions" s ON s."threadId" = r."threadId"
        WHERE r."id" = "external_agent_turns"."runId"
          AND r."threadId" = "external_agent_turns"."threadId"
          AND r."botId" = s."linkBotId"
          AND r."spaceId" = NULLIF(current_setting('app.space_id', true), '')
          AND r."userId" = NULLIF(current_setting('app.user_id', true), '')
    )
);
CREATE POLICY "external_agent_turns_system" ON "external_agent_turns"
    USING ((SELECT app_rls_bypass()));
