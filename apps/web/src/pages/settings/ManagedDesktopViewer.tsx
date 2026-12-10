import { Trans } from "@lingui/react/macro";
import type RFB from "@novnc/novnc";
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from "@rakazo/ui-web";
import { useEffect, useId, useRef, useState } from "react";

import type { Credentials, ViewerStatus } from "./connect-managed-desktop";
import { connectManagedDesktop } from "./connect-managed-desktop";

export function ManagedDesktopViewer({
  spaceId,
  deviceId,
  name,
  onClose,
}: {
  spaceId: string;
  deviceId: string;
  name: string;
  onClose: () => void;
}) {
  const [surface, setSurface] = useState<HTMLDivElement | null>(null);
  const client = useRef<RFB | null>(null);
  const fieldsId = useId();
  const [status, setStatus] = useState<ViewerStatus>("connecting");
  const [credentialFields, setCredentialFields] = useState<(keyof Credentials)[]>([]);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const target = surface;
    if (!target) return;
    const controller = new AbortController();
    void connectManagedDesktop({
      target,
      spaceId,
      deviceId,
      signal: controller.signal,
      status: setStatus,
      credentials: setCredentialFields,
    })
      .then((rfb) => {
        if (!controller.signal.aborted) client.current = rfb;
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("disconnected");
      });
    return () => {
      controller.abort();
      client.current = null;
      target.replaceChildren();
    };
  }, [attempt, deviceId, spaceId, surface]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[min(94vw,72rem)]">
        <DialogHeader>
          <DialogTitle>{name}</DialogTitle>
        </DialogHeader>
        <div className="relative h-[65dvh] overflow-hidden rounded-lg border bg-background">
          <div ref={setSurface} className="size-full" />
          {credentialFields.length ? (
            <form
              className="absolute inset-0 grid place-items-center bg-background/95 p-4"
              onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const credentials = Object.fromEntries(new FormData(form)) as Partial<Credentials>;
                client.current?.sendCredentials(credentials);
                form.reset();
                setCredentialFields([]);
              }}
            >
              <div className="grid w-full max-w-xs gap-3">
                {credentialFields.includes("username") ? (
                  <div className="grid gap-1">
                    <Label htmlFor={`${fieldsId}-username`}>
                      <Trans>Desktop username</Trans>
                    </Label>
                    <Input
                      id={`${fieldsId}-username`}
                      name="username"
                      autoComplete="off"
                      required
                    />
                  </div>
                ) : null}
                {credentialFields.includes("password") ? (
                  <div className="grid gap-1">
                    <Label htmlFor={`${fieldsId}-password`}>
                      <Trans>Desktop password</Trans>
                    </Label>
                    <Input
                      id={`${fieldsId}-password`}
                      name="password"
                      type="password"
                      autoComplete="off"
                      required
                    />
                  </div>
                ) : null}
                {credentialFields.includes("target") ? (
                  <div className="grid gap-1">
                    <Label htmlFor={`${fieldsId}-target`}>
                      <Trans>Desktop login target</Trans>
                    </Label>
                    <Input id={`${fieldsId}-target`} name="target" autoComplete="off" required />
                  </div>
                ) : null}
                <Button type="submit">
                  <Trans>Sign in to desktop</Trans>
                </Button>
              </div>
            </form>
          ) : status !== "connected" ? (
            <div className="absolute inset-0 grid place-items-center bg-background p-4">
              <div className="space-y-3 text-center">
                <p className="text-body text-muted-foreground" role="status">
                  {status === "connecting" ? <Trans>Connecting to desktop</Trans> : null}
                  {status === "disconnected" ? <Trans>Desktop connection closed</Trans> : null}
                  {status === "verification" ? (
                    <Trans>This desktop requires server identity verification</Trans>
                  ) : null}
                </p>
                {status === "disconnected" ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setStatus("connecting");
                      setAttempt((value) => value + 1);
                    }}
                  >
                    <Trans>Reconnect</Trans>
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
