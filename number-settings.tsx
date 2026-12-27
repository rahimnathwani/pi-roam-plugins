// The number's Settings: the next step of setting it up on top, then its chats, voice notes and the number itself.
import { Button, ButtonLink, Card, Heading, Input, Stack, Text } from "@earendil-works/elanor-react";
import {
	type Action,
	ActionRow,
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useComponent,
	useLinks,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { QrCode } from "@earendil-works/pi-roam/v1/web/things";
import { type ReactNode, useState } from "react";
import type { FailureReason, NumberKind } from "./contract.ts";
import { messages } from "./messages.ts";

export const SETTINGS_READ = ["status", "enabled", "owner", "ownerFound", "direct", "groups", "speech"] as const;
export const STATUS_READ = ["status"] as const;

type SettingsProps = ThingSettingsProps<typeof NumberKind, typeof SETTINGS_READ>;
type Edit = NonNullable<SettingsProps["held"]["can"]["edit"]>;
type Shared = { readonly edit: Edit; readonly action: Action };

/** A typed phone number as digits only, or undefined when it can't be one in international form. */
export function digitsOf(typed: string): string | undefined {
	const digits = typed.replace(/^\s*(?:\+|00)/, "").replace(/[\s().-]/g, "");
	return /^[1-9]\d{6,14}$/.test(digits) ? digits : undefined;
}

export function NumberSettings({ held, readOnly }: SettingsProps) {
	const { status, owner } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	return (
		<Stack align="stretch" gap="medium">
			{edit && (
				<Card data-whatsapp-step={owner === "" ? "owner" : status.kind}>
					<Stack gap="small" align="start">
						{owner === "" ? (
							<OwnerStep action={action} edit={edit} />
						) : (
							<NextStep action={action} edit={edit} held={held} />
						)}
					</Stack>
				</Card>
			)}
			{owner !== "" && <Chats action={action} edit={edit} held={held} />}
			{owner !== "" && <VoiceNotes action={action} edit={edit} held={held} />}
			{owner !== "" && <TheNumber action={action} edit={edit} held={held} />}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

type PartProps = Pick<SettingsProps, "held"> & { readonly edit: Edit | undefined; readonly action: Action };

function Title({ children }: { readonly children: ReactNode }) {
	return (
		<Heading level={3} size={5}>
			{children}
		</Heading>
	);
}

function PhoneForm({
	label,
	button,
	initial = "",
	pending,
	onSubmit,
}: {
	readonly label: string;
	readonly button: string;
	readonly initial?: string;
	readonly pending: boolean;
	readonly onSubmit: (digits: string) => void;
}) {
	const { t } = useMessages(messages);
	const [typed, setTyped] = useState(initial);
	const digits = digitsOf(typed);
	const submit = () => {
		if (digits !== undefined && !pending) onSubmit(digits);
	};
	return (
		<Stack gap="small" align="start">
			<Input
				type="tel"
				inputMode="tel"
				autoComplete="off"
				aria-label={label}
				placeholder={label}
				value={typed}
				onChange={(event) => setTyped(event.currentTarget.value)}
				onKeyDown={(event) => {
					if (event.key === "Enter") submit();
				}}
				data-whatsapp-phone=""
			/>
			{digits === undefined && typed.trim().length > 6 && <Text>{t("ownerInvalid")}</Text>}
			<Button
				hierarchy="primary"
				pending={pending}
				disabled={digits === undefined}
				onClick={submit}
				data-whatsapp-phone-save=""
			>
				{button}
			</Button>
		</Stack>
	);
}

function OwnerStep({ edit, action }: Shared) {
	const { t } = useMessages(messages);
	return (
		<>
			<Title>{t("ownerTitle")}</Title>
			<Text>{t("ownerBody")}</Text>
			<PhoneForm
				label={t("ownerPlaceholder")}
				button={t("save")}
				pending={action.pending}
				onSubmit={(owner) => void action.run((ctx) => edit.setOwner({ owner }, ctx))}
			/>
		</>
	);
}

/** What to do now, by the state of the connection. */
function NextStep({ held, edit, action }: Pick<SettingsProps, "held"> & Shared) {
	const { status, owner, ownerFound } = held.data;
	const { t } = useMessages(messages);
	switch (status.kind) {
		case "off":
			return (
				<>
					<Title>{t("offTitle")}</Title>
					<SwitchOn action={action} edit={edit} label={t("switchOn")} />
				</>
			);
		case "unlinked":
			return (
				<>
					<Title>{t("linkTitle")}</Title>
					<Text>{t("linkBody")}</Text>
					<Text>{t("linkRisk")}</Text>
					<LinkButtons action={action} edit={edit} />
				</>
			);
		case "linking":
			return <PairingStep action={action} edit={edit} />;
		case "connecting":
			return <Title>{t("connectingTitle")}</Title>;
		case "failed": {
			const again = status.reason === "logged-out" || status.reason === "expired";
			return (
				<>
					<Title>{t("failedTitle")}</Title>
					<FailureText reason={status.reason} />
					{again ? (
						<LinkButtons action={action} edit={edit} />
					) : (
						<SwitchOn action={action} edit={edit} label={t("tryAgain")} />
					)}
				</>
			);
		}
		case "connected":
			if (status.number === owner)
				return (
					<>
						<Title>{t("linkTitle")}</Title>
						<Text>{t("ownNumber")}</Text>
						<Button pending={action.pending} onClick={() => void action.run((ctx) => edit.unlink({}, ctx))}>
							{t("unlink")}
						</Button>
					</>
				);
			if (!ownerFound)
				return (
					<>
						<Title>{t("ownerTitle")}</Title>
						<Text>{t("ownerNotFound", owner)}</Text>
					</>
				);
			return (
				<>
					<Title>{t("readyTitle")}</Title>
					<Text>{status.restricted ? t("restricted") : t("readyBody", status.number)}</Text>
					<ButtonLink
						hierarchy="secondary"
						href={`https://wa.me/${status.number}`}
						target="_blank"
						rel="noopener noreferrer"
					>
						{t("openChat")}
					</ButtonLink>
				</>
			);
	}
}

function SwitchOn({ edit, action, label }: Shared & { readonly label: string }) {
	return (
		<Button
			hierarchy="primary"
			pending={action.pending}
			onClick={() => void action.run((ctx) => edit.setEnabled({ enabled: true }, ctx))}
		>
			{label}
		</Button>
	);
}

function LinkButtons({ edit, action }: Shared) {
	const { t } = useMessages(messages);
	const [byCode, setByCode] = useState(false);
	const link = (phone: string | null) => void action.run((ctx) => edit.link({ phone }, ctx));
	if (byCode)
		return (
			<>
				<PhoneForm label={t("codePlaceholder")} button={t("codeAsk")} pending={action.pending} onSubmit={link} />
				<Button hierarchy="secondary" onClick={() => setByCode(false)}>
					{t("back")}
				</Button>
			</>
		);
	return (
		<Stack direction="row" gap="small" wrap="wrap">
			<Button hierarchy="primary" pending={action.pending} onClick={() => link(null)} data-whatsapp-link-qr="">
				{t("linkQr")}
			</Button>
			<Button hierarchy="secondary" onClick={() => setByCode(true)} data-whatsapp-link-code="">
				{t("linkCode")}
			</Button>
		</Stack>
	);
}

/** The code to scan or type, live: WhatsApp renews it. */
function PairingStep({ edit, action }: Shared) {
	const { t } = useMessages(messages);
	const Qr = useComponent(QrCode);
	const pairing = useWatch(edit.pairing);
	const cancel = (
		<Button
			hierarchy="secondary"
			pending={action.pending}
			onClick={() => void action.run((ctx) => edit.cancelLink({}, ctx))}
			data-whatsapp-cancel=""
		>
			{t("cancel")}
		</Button>
	);
	if (!pairing)
		return (
			<>
				<Title>{t("waiting")}</Title>
				{cancel}
			</>
		);
	return pairing.kind === "qr" ? (
		<>
			<Title>{t("scanTitle")}</Title>
			<Text>{t("scanBody")}</Text>
			<div data-whatsapp-qr="" style={{ inlineSize: "min(100%, 18rem)" }}>
				{Qr && <Qr label={t("scanLabel")} text={pairing.text} />}
			</div>
			{cancel}
		</>
	) : (
		<>
			<Title>{t("typeTitle")}</Title>
			<Text>{t("typeBody")}</Text>
			<Text data-whatsapp-code="">
				<strong style={{ fontFamily: "monospace", fontSize: "1.5rem", letterSpacing: "0.15em" }}>
					{`${pairing.code.slice(0, 4)}-${pairing.code.slice(4)}`}
				</strong>
			</Text>
			{cancel}
		</>
	);
}

function Chats({ held, edit, action }: PartProps) {
	const { direct, groups, status } = held.data;
	const { t } = useMessages(messages);
	const links = useLinks();
	const href = (session: NonNullable<typeof direct>) => links.href({ kind: "workspace", workspace: session });
	if (status.kind === "unlinked" && direct === null && groups.length === 0) return null;
	return (
		<>
			<div>
				<RowHeading>{t("chats")}</RowHeading>
				<RowList>
					{direct === null ? (
						<ValueRow label={t("direct")} value={t("directEmpty")} />
					) : (
						<ActionRow label={t("direct")} href={href(direct)} plain />
					)}
				</RowList>
			</div>
			<div>
				<RowHeading>{t("groups")}</RowHeading>
				<RowNote>{groups.length === 0 ? t("groupsEmpty") : t("groupsHint")}</RowNote>
				<RowList>
					{groups.flatMap(({ chat, name, on, audience, session }) => [
						<SwitchRow
							key={chat}
							checked={on}
							disabled={!edit}
							label={name}
							data={{ "data-whatsapp-group": chat, "data-on": String(on) }}
							{...(session ? { href: href(session) } : {})}
							{...(edit
								? {
										onChange: (next: boolean) =>
											void action.overlap((ctx) => edit.switchGroup({ chat, on: next }, ctx)),
									}
								: {})}
						/>,
						...(on
							? [
									<SwitchRow
										key={`${chat}/everyone`}
										checked={audience === "everyone"}
										disabled={!edit}
										label={t("everyone", name)}
										description={t("everyoneHint")}
										data={{ "data-whatsapp-everyone": chat, "data-on": String(audience === "everyone") }}
										{...(edit
											? {
													onChange: (everyone: boolean) =>
														void action.overlap((ctx) =>
															edit.setAudience({ chat, audience: everyone ? "everyone" : "owner" }, ctx),
														),
												}
											: {})}
									/>,
								]
							: []),
					])}
				</RowList>
			</div>
		</>
	);
}

function VoiceNotes({ held, edit, action }: PartProps) {
	const { speech } = held.data;
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	return (
		<div>
			<RowHeading>{t("speech")}</RowHeading>
			<RowNote>{t("speechBody")}</RowNote>
			<RowList>
				{speech && <ValueRow label={speech.model} value={new URL(speech.url).host} />}
				{edit && (
					<ActionRow
						data={{ "data-whatsapp-speech": speech ? "set" : "none" }}
						label={speech ? t("speechChange") : t("speechSetUp")}
						onChoose={() => setOpen(!open)}
					/>
				)}
				{edit && speech && (
					<ActionRow
						danger
						label={t("speechRemove")}
						disabled={action.pending}
						onChoose={() => void action.run((ctx) => edit.removeSpeech({}, ctx))}
					/>
				)}
			</RowList>
			{edit && open && <SpeechForm action={action} edit={edit} speech={speech} onSaved={() => setOpen(false)} />}
		</div>
	);
}

function SpeechForm({
	speech,
	edit,
	action,
	onSaved,
}: Shared & { readonly speech: SettingsProps["held"]["data"]["speech"]; readonly onSaved: () => void }) {
	const { t } = useMessages(messages);
	const [url, setUrl] = useState(speech?.url ?? "");
	const [model, setModel] = useState(speech?.model ?? "");
	const [key, setKey] = useState("");
	const valid = /^https?:\/\/[^\s/?#@]+(\/[^\s?#]*)?$/.test(url.trim()) && model.trim() !== "";
	const save = () =>
		void action.run(async (ctx) => {
			await edit.setSpeech({ url: url.trim(), model: model.trim(), key: key.trim() }, ctx);
			setKey("");
			onSaved();
		});
	const keyLabel = speech?.key ? t("speechKeySaved") : t("speechKey");
	return (
		<Stack gap="small" align="start" style={{ paddingBlock: "0.75rem" }}>
			<Input
				type="url"
				data-whatsapp-speech-url=""
				aria-label={t("speechUrl")}
				placeholder={t("speechUrl")}
				value={url}
				onChange={(event) => setUrl(event.currentTarget.value)}
			/>
			<Input
				data-whatsapp-speech-model=""
				aria-label={t("speechModel")}
				placeholder={t("speechModel")}
				value={model}
				onChange={(event) => setModel(event.currentTarget.value)}
			/>
			<Input
				type="password"
				autoComplete="off"
				aria-label={keyLabel}
				placeholder={keyLabel}
				value={key}
				onChange={(event) => setKey(event.currentTarget.value)}
			/>
			<Button
				hierarchy="primary"
				pending={action.pending}
				disabled={!valid}
				onClick={save}
				data-whatsapp-speech-save=""
			>
				{t("save")}
			</Button>
		</Stack>
	);
}

function TheNumber({ held, edit, action }: PartProps) {
	const { owner, enabled, status } = held.data;
	const { t } = useMessages(messages);
	const [changing, setChanging] = useState(false);
	const linked = status.kind !== "unlinked" && status.kind !== "linking";
	return (
		<div>
			<RowHeading>{t("number")}</RowHeading>
			<RowList>
				<ValueRow label={t("owner")} value={`+${owner}`} />
				{edit && <ActionRow label={t("changeOwner")} onChoose={() => setChanging(!changing)} />}
				<SwitchRow
					checked={enabled}
					disabled={!edit || action.pending}
					label={t("enabled")}
					description={t("enabledHint")}
					{...(edit
						? {
								onChange: (next: boolean) => void action.run((ctx) => edit.setEnabled({ enabled: next }, ctx)),
							}
						: {})}
				/>
				{edit && linked && (
					<ActionRow
						danger
						label={t("unlink")}
						disabled={action.pending}
						onChoose={() => void action.run((ctx) => edit.unlink({}, ctx))}
					/>
				)}
			</RowList>
			{edit && linked && <RowNote>{t("unlinkHint")}</RowNote>}
			{edit && changing && (
				<PhoneForm
					label={t("ownerPlaceholder")}
					button={t("save")}
					initial={`+${owner}`}
					pending={action.pending}
					onSubmit={(next) =>
						void action.run(async (ctx) => {
							await edit.setOwner({ owner: next }, ctx);
							setChanging(false);
						})
					}
				/>
			)}
		</div>
	);
}

const FAILURES = {
	"logged-out": "failedLoggedOut",
	replaced: "failedReplaced",
	refused: "failedRefused",
	outdated: "failedOutdated",
	expired: "failedExpired",
	secret: "failedSecret",
	error: "failedError",
} as const satisfies Record<FailureReason, string>;

/** Why the number is not connected, in words. */
function FailureText({ reason }: { readonly reason: FailureReason }) {
	const { t } = useMessages(messages);
	return <Text>{t(FAILURES[reason])}</Text>;
}
export function NumberStatusLine({ held }: ThingSettingsProps<typeof NumberKind, typeof STATUS_READ>) {
	const { status } = held.data;
	const { t } = useMessages(messages);
	switch (status.kind) {
		case "off":
			return <Text>{t("statusOff")}</Text>;
		case "unlinked":
			return <Text>{t("statusUnlinked")}</Text>;
		case "linking":
			return <Text>{t("statusLinking")}</Text>;
		case "connecting":
			return <Text>{t("statusConnecting")}</Text>;
		case "connected":
			return (
				<Text>
					{status.restricted ? t("statusRestricted", status.number) : t("statusConnected", status.number)}
				</Text>
			);
		case "failed":
			return <FailureText reason={status.reason} />;
	}
}
