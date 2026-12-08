import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import fastModeExtension from "../models/fast.ts";
import {
	OPENAI_FAST_MODE_ENV,
	parseFastTier,
	subagentEnvironment,
	supportsUltrafast,
} from "../shared/fast-mode.ts";

type Handler = (event: unknown, ctx: unknown) => unknown;
type CommandHandler = (args: string, ctx: unknown) => Promise<void>;

function harness() {
	const commands = new Map<string, { getArgumentCompletions?: (prefix: string) => unknown; handler: CommandHandler }>();
	const events = new Map<string, Handler>();
	const statuses = new Map<string, string | undefined>();
	const notices: string[] = [];
	const pi = {
		registerCommand: (name: string, definition: { handler: CommandHandler }) => {
			commands.set(name, definition);
		},
		on: (event: string, handler: Handler) => {
			events.set(event, handler);
		},
		appendEntry: () => {},
	};
	fastModeExtension(pi as never);

	let model: { provider: string; id: string } | undefined = { provider: "openai-codex", id: "gpt-6.2-sol" };
	const ctx = () => ({
		model,
		sessionManager: { getBranch: () => [] },
		ui: {
			setStatus: (id: string, value: string | undefined) => {
				statuses.set(id, value);
			},
			notify: (message: string) => {
				notices.push(message);
			},
		},
	});

	return {
		commands,
		events,
		statuses,
		notices,
		ctx,
		selectModel: (next: { provider: string; id: string } | undefined) => {
			model = next;
		},
		start: () => events.get("session_start")?.({}, ctx()),
		run: async (args: string) => {
			await commands.get("fast")?.handler(args, ctx());
		},
		status: () => statuses.get("openai-fast-mode"),
		request: (payload: Record<string, unknown> = { model: "gpt-6.2-sol" }) =>
			events.get("before_provider_request")?.({ payload }, ctx()) as
				| Record<string, unknown>
				| undefined,
	};
}

describe("fast mode tier parsing", () => {
	test("accepts tier names and the legacy on flag", () => {
		expect(parseFastTier("1")).toBe("fast");
		expect(parseFastTier("fast")).toBe("fast");
		expect(parseFastTier("priority")).toBe("fast");
		expect(parseFastTier("ultrafast")).toBe("ultrafast");
		expect(parseFastTier("Ultra")).toBe("ultrafast");
		expect(parseFastTier(undefined)).toBeUndefined();
		expect(parseFastTier("off")).toBeUndefined();
	});

	test("only gpt-6.2-sol is served on the ultrafast tier", () => {
		expect(supportsUltrafast("gpt-6.2-sol")).toBe(true);
		expect(supportsUltrafast("openai-codex/gpt-6.2-sol")).toBe(true);
		expect(supportsUltrafast("gpt-6.1-sol")).toBe(false);
		expect(supportsUltrafast("gpt-6.2-astra")).toBe(false);
		expect(supportsUltrafast(undefined)).toBe(false);
	});

	test("propagates the tier to codex subagents only", () => {
		const env = { [OPENAI_FAST_MODE_ENV]: "ultrafast" };
		expect(subagentEnvironment("openai-codex/gpt-6.2-sol", env)[OPENAI_FAST_MODE_ENV]).toBe("ultrafast");
		expect(subagentEnvironment("openai-codex-2/gpt-6.2-sol", { ...env, [OPENAI_FAST_MODE_ENV]: "1" })[
			OPENAI_FAST_MODE_ENV
		]).toBe("fast");
		expect(subagentEnvironment("anthropic/claude", env)[OPENAI_FAST_MODE_ENV]).toBeUndefined();
		expect(subagentEnvironment("openai-codex/gpt-6.2-sol", {})[OPENAI_FAST_MODE_ENV]).toBeUndefined();
	});
});

describe("/fast command", () => {
	let saved: string | undefined;

	beforeEach(() => {
		saved = process.env[OPENAI_FAST_MODE_ENV];
		delete process.env[OPENAI_FAST_MODE_ENV];
	});

	afterEach(() => {
		if (saved === undefined) delete process.env[OPENAI_FAST_MODE_ENV];
		else process.env[OPENAI_FAST_MODE_ENV] = saved;
	});

	test("cycles off, fast, ultrafast, then off", async () => {
		const h = harness();
		h.start();
		expect(h.status()).toBeUndefined();

		await h.run("");
		expect(h.status()).toBe("fast:⚡");
		expect(process.env[OPENAI_FAST_MODE_ENV]).toBe("fast");
		expect(h.request()).toMatchObject({ service_tier: "priority" });

		await h.run("");
		expect(h.status()).toBe("ultra:⚡⚡");
		expect(process.env[OPENAI_FAST_MODE_ENV]).toBe("ultrafast");
		expect(h.request()).toMatchObject({ service_tier: "ultrafast" });

		await h.run("");
		expect(h.status()).toBeUndefined();
		expect(process.env[OPENAI_FAST_MODE_ENV]).toBeUndefined();
		expect(h.request()).toBeUndefined();
	});

	test("falls back to priority on models without ultrafast", async () => {
		const h = harness();
		h.start();
		await h.run("ultrafast");
		h.selectModel({ provider: "openai-codex", id: "gpt-6.1-sol" });
		h.events.get("model_select")?.({}, h.ctx());
		expect(h.status()).toBe("ultra:fallback");
		expect(h.request()).toMatchObject({ service_tier: "priority" });
	});

	test("leaves non-OpenAI models untouched", async () => {
		const h = harness();
		h.start();
		await h.run("ultrafast");
		h.selectModel({ provider: "anthropic", id: "claude-sonnet-4-5" });
		h.events.get("model_select")?.({}, h.ctx());
		expect(h.request()).toBeUndefined();
		expect(h.status()).toBe("ultra:standby");
	});

	test("takes explicit arguments and rejects junk", async () => {
		const h = harness();
		h.start();
		await h.run("fast");
		expect(h.status()).toBe("fast:⚡");
		await h.run("off");
		expect(h.status()).toBeUndefined();
		await h.run("turbo");
		expect(h.status()).toBeUndefined();
		expect(h.notices.at(-1)).toContain("Usage: /fast");
	});

	test("restores the tier from the session branch", async () => {
		const h = harness();
		const branch = [{ type: "custom", customType: "openai-fast-mode-state", data: { tier: "ultrafast" } }];
		h.events.get("session_start")?.(
			{},
			{
				model: { provider: "openai-codex", id: "gpt-6.2-sol" },
				sessionManager: { getBranch: () => branch },
				ui: { setStatus: () => {}, notify: () => {} },
			},
		);
		expect(h.request()).toMatchObject({ service_tier: "ultrafast" });
	});

	test("restores legacy enabled entries as fast", () => {
		const h = harness();
		const branch = [{ type: "custom", customType: "openai-fast-mode-state", data: { enabled: true } }];
		h.events.get("session_start")?.(
			{},
			{
				model: { provider: "openai-codex", id: "gpt-6.2-sol" },
				sessionManager: { getBranch: () => branch },
				ui: { setStatus: (id: string, value: string | undefined) => h.statuses.set(id, value), notify: () => {} },
			},
		);
		expect(h.status()).toBe("fast:⚡");
	});
});
