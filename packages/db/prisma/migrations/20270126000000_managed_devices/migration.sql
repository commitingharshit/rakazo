CREATE TABLE "managed_devices" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerDeviceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "managed_devices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "managed_devices_spaceId_userId_fkey"
        FOREIGN KEY ("spaceId", "userId") REFERENCES "space_members"("spaceId", "userId")
        ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "managed_devices_spaceId_userId_provider_providerDeviceId_key"
    ON "managed_devices"("spaceId", "userId", "provider", "providerDeviceId");

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakazo_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON "managed_devices" TO rakazo_app;
    END IF;
END $$;

ALTER TABLE "managed_devices" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "managed_devices_owner" ON "managed_devices"
    USING ("spaceId" = NULLIF(current_setting('app.space_id', true), '')
        AND "userId" = NULLIF(current_setting('app.user_id', true), ''));
CREATE POLICY "managed_devices_system" ON "managed_devices"
    USING ((SELECT app_rls_bypass()));
