import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	type FastTier,
	isOpenAICodexProvider,
	OPENAI_FAST_MODE_ENV,
	parseFastTier,
	supportsUltrafast,
} from "../shared/fast-mode.ts";

const STATE_ENTRY_TYPE = "openai-fast-mode-state";
const STATUS_ID = "openai-fast-mode";

type FastMode = FastTier | "off";

/** Wire values: `fast` mode sends `priority`, which the API treats as the `fast` alias. */
type ServiceTier = "priority" | "ultrafast";

const CYCLE: Record<FastMode, FastMode> = {
	off: "fast",
	fast: "ultrafast",
	ultrafast: "off",
};

type FastModeState = {
	tier?: FastMode;
	/** Legacy field written before ultrafast existed. */
	enabled?: boolean;
};

type ModelRef = {
	provider: string;
	id?: string;
};

/**
 * Resolve the tier to request. Ultrafast is only served for a handful of models,
 * so any other model keeps the priority tier instead of sending an invalid value.
 */
function resolveServiceTier(mode: FastMode, model: ModelRef | undefined): ServiceTier | undefined {
	if (mode === "off") return undefined;
	if (mode === "ultrafast" && supportsUltrafast(model?.id)) return "ultrafast";
	return "priority";
}

function isOpenAIProvider(model: ModelRef | undefined): boolean {
	if (!model) return false;
	return model.provider === "openai" || isOpenAICodexProvider(model.provider);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMode(args: string): FastMode | undefined {
	switch (args) {
		case "":
			return "off";
		case "on":
		case "fast":
		case "priority":
			return "fast";
		case "off":
			return "off";
		case "ultra":
		case "ultrafast":
			return "ultrafast";
		default:
			return undefined;
	}
}

function restoreState(ctx: ExtensionContext): FastMode | undefined {
	let mode: FastMode | undefined;
	for (const entry of ctx.sessionManager.getBranch()) {
		if (entry.type !== "custom" || entry.customType !== STATE_ENTRY_TYPE) continue;
		const state = entry.data as FastModeState | undefined;
		if (state?.tier === "off" || state?.tier === "fast" || state?.tier === "ultrafast") {
			mode = state.tier;
		} else if (typeof state?.enabled === "boolean") {
			mode = state.enabled ? "fast" : "off";
		}
	}
	return mode;
}

function statusLabel(mode: FastMode, model: ModelRef | undefined): string | undefined {
	if (mode === "off") return undefined;
	if (!isOpenAIProvider(model)) return mode === "fast" ? "fast:standby" : "ultra:standby";
	if (mode === "fast") return "fast:⚡";
	return supportsUltrafast(model?.id) ? "ultra:⚡⚡" : "ultra:fallback";
}

export default function fastModeExtension(pi: ExtensionAPI): void {
	let mode: FastMode = "off";

	function syncEnvironment(): void {
		if (mode === "off") {
			delete process.env[OPENAI_FAST_MODE_ENV];
		} else {
			process.env[OPENAI_FAST_MODE_ENV] = mode;
		}
	}

	function updateStatus(ctx: ExtensionContext): void {
		ctx.ui.setStatus(STATUS_ID, statusLabel(mode, ctx.model));
	}

	function describeState(ctx: ExtensionContext): string {
		if (mode === "off") return "OpenAI fast mode is off. Requests use the default service tier.";
		if (!isOpenAIProvider(ctx.model)) {
			return `OpenAI ${mode} mode is on and will apply when an OpenAI or OpenAI Codex model is selected.`;
		}
		if (mode === "fast") {
			return "OpenAI fast mode is on. Requests use the priority service tier.";
		}
		if (resolveServiceTier(mode, ctx.model) === "ultrafast") {
			return "Ultrafast mode is on. Requests use the ultrafast service tier. pi's cost estimate has no ultrafast multiplier.";
		}
		return "Ultrafast mode is on, but this model is not served on the ultrafast tier, so requests use priority instead.";
	}

	pi.registerCommand("fast", {
		description: "Cycle OpenAI service tier with /fast [off|fast|ultrafast|status]",
		getArgumentCompletions: (prefix) => {
			const options = [
				{ value: "off", label: "off", description: "Use the default service tier" },
				{ value: "fast", label: "fast", description: "Use the priority service tier" },
				{
					value: "ultrafast",
					label: "ultrafast",
					description: "Use the access-controlled ultrafast tier",
				},
				{ value: "status", label: "status", description: "Show the current fast-mode state" },
			];
			const query = prefix.trim().toLowerCase();
			const matches = options.filter((option) => option.value.startsWith(query));
			return matches.length > 0 ? matches : null;
		},
		handler: async (args, ctx) => {
			const value = args.trim().toLowerCase();
			if (value === "status") {
				ctx.ui.notify(describeState(ctx), "info");
				return;
			}
			const requested = parseMode(value);
			if (!requested) {
				ctx.ui.notify("Usage: /fast [off|fast|ultrafast|status]", "warning");
				return;
			}

			// A bare /fast cycles; an explicit argument sets the tier directly.
			mode = value === "" ? CYCLE[mode] : requested;
			syncEnvironment();
			pi.appendEntry<FastModeState>(STATE_ENTRY_TYPE, { tier: mode });
			updateStatus(ctx);
			ctx.ui.notify(describeState(ctx), "info");
		},
	});

	pi.on("session_start", (_event, ctx) => {
		mode = restoreState(ctx) ?? parseFastTier(process.env[OPENAI_FAST_MODE_ENV]) ?? "off";
		syncEnvironment();
		updateStatus(ctx);
	});

	pi.on("model_select", (_event, ctx) => {
		updateStatus(ctx);
	});

	pi.on("before_provider_request", (event, ctx) => {
		if (!isOpenAIProvider(ctx.model) || !isRecord(event.payload)) return;
		const tier = resolveServiceTier(mode, ctx.model);
		if (!tier) return;
		return { ...event.payload, service_tier: tier };
	});

	pi.on("session_shutdown", (_event, ctx) => {
		delete process.env[OPENAI_FAST_MODE_ENV];
		ctx.ui.setStatus(STATUS_ID, undefined);
	});
}
