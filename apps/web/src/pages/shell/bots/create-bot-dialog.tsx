import { Trans, useLingui } from "@lingui/react/macro";
import type { BotAvatarSet, Space } from "@rakazo/contracts";
import { BOT_INSTRUCTIONS_MAX_LENGTH, BOT_NAME_MAX_LENGTH } from "@rakazo/contracts";
import {
  chooseSpaceId,
  newBotLook,
  newBotLookInput,
  newBotPreviewIdentity,
  ORGANIC_PREVIEW_IDENTITIES,
} from "@rakazo/core";
import {
  BotAvatar,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
  OptionSelect,
  Textarea,
} from "@rakazo/ui-web";
import { useEffect, useId, useRef, useState } from "react";
import { useSave } from "../../../lib/query/query";
import type { RpcClient } from "../../../lib/query/rpc";
import { errorText } from "../../../lib/query/user-error";
import { useMemberLimits } from "../../../lib/spaces/space-policy";
import { BotLookPicker } from "./avatar-studio-popover";

export interface CreateBotDialogInput {
  name: string;
  instructions?: string;
  hermes?: { origin: string; key: string; requestId: string };
  color: string;
  /** Reserve the logo preview's persistent seed through creation and retries. */
  id?: string;
  /** The organic family the preview drew; omitted when a studio shape is picked. */
  avatarFamily?: number;
  /** The chosen space, when it is not the current one. */
  spaceId?: string;
}

/** Mounted only while open; the parent unmounts it from `onCancel` or after `onCreate`. */
export function CreateBotDialog({
  avatarSet,
  spaces,
  currentSpaceId,
  hermesOrigins = [],
  onCancel,
  onCreate,
}: {
  /** The account's set: the server gives it to the new bot, so the preview draws it too. */
  avatarSet: BotAvatarSet;
  spaces: readonly Space[];
  currentSpaceId: string | null;
  hermesOrigins?: readonly string[];
  onCancel: () => void;
  onCreate: (input: CreateBotDialogInput, client: RpcClient) => Promise<void>;
}) {
  const { t } = useLingui();
  const spaceSelectId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const soulId = useId();
  const [linking, setLinking] = useState(false);
  const [gateway, setGateway] = useState("");
  const [gatewayKey, setGatewayKey] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  const origin = hermesOrigins.includes(gateway) ? gateway : (hermesOrigins[0] ?? "");
  const [spaceId, setSpaceId] = useState(() => chooseSpaceId(null, spaces, currentSpaceId));
  useEffect(() => {
    if (spaces.length === 0) return;
    setSpaceId((current) => chooseSpaceId(current, spaces, currentSpaceId));
  }, [spaces, currentSpaceId]);
  const [look, setLook] = useState(newBotLook);
  const identity = newBotPreviewIdentity(avatarSet, look);
  // Creating the bot closes this dialog, so a success keeps it held.
  const save = useSave({ save: onCreate, closesScreen: true });
  const submitting = save.pending;
  const error = save.error ? errorText(save.error, t`Could not create bot`) : null;
  const trimmed = name.trim();
  const { botsLocked } = useMemberLimits(spaceId);

  const linkValid = !linking || Boolean(origin && gatewayKey.trim());

  function create() {
    if (!trimmed || submitting || botsLocked || !linkValid) return;
    save.run({
      name: trimmed,
      ...(!linking && instructions.trim() ? { instructions } : {}),
      ...(linking ? { hermes: { origin, key: gatewayKey, requestId } } : {}),
      ...newBotLookInput(avatarSet, look),
      ...(spaceId && spaceId !== currentSpaceId ? { spaceId } : {}),
    });
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onCancel();
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        initialFocus={nameRef}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
        data-testid="create-bot-dialog"
      >
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            create();
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-center">
              {linking ? <Trans>Link existing agent</Trans> : <Trans>New bot</Trans>}
            </DialogTitle>
          </DialogHeader>
          {!linking ? (
            <div className="flex justify-center py-2">
              <BotAvatar color={look.color} identity={identity} size={96} avatarSet={avatarSet} />
            </div>
          ) : null}
          {spaces.length > 1 ? (
            <Field>
              <FieldLabel htmlFor={spaceSelectId}>
                <Trans>Space</Trans>
              </FieldLabel>
              <OptionSelect
                id={spaceSelectId}
                value={spaceId}
                onValueChange={setSpaceId}
                options={spaces.map((space) => ({ value: space.id, label: space.name }))}
                data-testid="create-bot-space"
              />
            </Field>
          ) : null}
          <Input
            ref={nameRef}
            aria-label={t`Name`}
            placeholder={t`Name your Bot`}
            value={name}
            maxLength={BOT_NAME_MAX_LENGTH}
            onChange={(event) => setName(event.target.value)}
            className="text-center"
          />
          {linking ? (
            <>
              <Field>
                <FieldLabel htmlFor="linked-hermes-gateway">
                  <Trans>Hermes gateway</Trans>
                </FieldLabel>
                <OptionSelect
                  id="linked-hermes-gateway"
                  options={hermesOrigins.map((value) => ({ value, label: value }))}
                  value={origin}
                  onValueChange={setGateway}
                  disabled={submitting}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="linked-hermes-key">
                  <Trans>Gateway key</Trans>
                </FieldLabel>
                <Input
                  id="linked-hermes-key"
                  autoComplete="off"
                  type="password"
                  value={gatewayKey}
                  onChange={(event) => setGatewayKey(event.target.value)}
                  disabled={submitting}
                />
              </Field>
            </>
          ) : null}
          {!linking ? (
            <Field>
              <FieldLabel htmlFor={soulId}>
                <Trans>SOUL.md</Trans>
              </FieldLabel>
              <Textarea
                id={soulId}
                rows={4}
                placeholder={t`Paste this agent’s instructions`}
                value={instructions}
                maxLength={BOT_INSTRUCTIONS_MAX_LENGTH}
                onChange={(event) => setInstructions(event.target.value)}
              />
            </Field>
          ) : null}
          {error ? (
            <p
              role="alert"
              data-testid="create-bot-error"
              className="text-body-sm text-destructive"
            >
              {error}
            </p>
          ) : null}
          {!linking ? (
            <BotLookPicker
              value={look.color}
              identity={identity}
              organicIdentities={ORGANIC_PREVIEW_IDENTITIES}
              avatarSet={avatarSet}
              onChange={(color, picked) => {
                setLook((current) => ({ ...current, color, identity: picked ?? current.identity }));
              }}
            />
          ) : null}
          {hermesOrigins.length ? (
            <Button
              type="button"
              variant="ghost"
              disabled={submitting}
              onClick={() => {
                setLinking(!linking);
                setGatewayKey("");
              }}
            >
              {linking ? <Trans>Create a native bot</Trans> : <Trans>Link existing agent</Trans>}
            </Button>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={submitting} onClick={onCancel}>
              <Trans>Cancel</Trans>
            </Button>
            <Button type="submit" disabled={!trimmed || submitting || botsLocked || !linkValid}>
              {linking ? <Trans>Link agent</Trans> : <Trans>Create</Trans>}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
