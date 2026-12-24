import { describe, expect, mock, test } from "bun:test";

const piDir =
	process.env.PI_CODING_AGENT_DIR ?? "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent";

// Other test files in this process replace `src` modules with partial stubs
// through Bun's process-wide mock registry, and `createRequire().resolve()` then
// answers with the bare specifier. Address the real files directly and tag them
// with `?real` so a mock registered by another file cannot stand in for them.
const dir = piDir.endsWith("/") ? piDir.slice(0, -1) : piDir;
const codingAgent = await import(`${dir}/dist/index.js?real`);
const tui = await import(`${dir}/../pi-tui/dist/index.js?real`);
const ai = await import(`${dir}/../pi-ai/dist/index.js?real`);
const typebox = await import(`${dir}/../../typebox/build/index.mjs?real`);
mock.module("@earendil-works/pi-coding-agent", () => codingAgent);
mock.module("@earendil-works/pi-tui", () => tui);
mock.module("@earendil-works/pi-ai", () => ai);
mock.module("typebox", () => typebox);

const { showAskDialog } = await import("../tools/permissions/ask-dialog.ts?collapse");
const { askViaUI } = await import("../tools/ask-question.ts?collapse");

const theme = {
	fg: (_color: string, text: string) => text,
	bg: (_color: string, text: string) => text,
	bold: (text: string) => text,
};
const tuiStub = { requestRender: () => {}, width: 80, height: 40, terminal: { rows: 40, columns: 80 } };

/** Capture the component a `ctx.ui.custom()` dialog hands to the renderer. */
function fakeCtx(onFactory: (component: any) => void, onDone: (value: any) => void) {
	return {
		hasUI: true,
		ui: {
			custom: async (factory: any) => {
				const component = factory(tuiStub, theme, {}, onDone);
				onFactory(component);
				// Never resolves: the test inspects the component directly.
				return await new Promise(() => {});
			},
		},
	} as any;
}

function lines(component: any, width = 60): string[] {
	return component.render(width).map((line: string) => line.trimEnd());
}

/** Raw rendered rows, padding kept: line widths are what the renderer checks. */
function widths(component: any, width: number): number[] {
	return component.render(width).map((line: string) => tui.visibleWidth(line));
}

describe("permission dialog collapse", () => {
	async function open() {
		let component: any;
		let settled: any = "unset";
		const ctx = fakeCtx(
			(c) => {
				component = c;
			},
			(value) => {
				settled = value;
			},
		);
		void showAskDialog(ctx, {
			header: "⛔ DANGEROUS — This may be destructive!",
			subtitle: "Run bash command (523 chars)",
			preview: "rm -rf /tmp/old-build\n".repeat(4).trim(),
			full: "rm -rf /tmp/old-build\n".repeat(20).trim(),
			truncated: true,
			allowLabel: "Allow",
			denyLabel: "Deny",
			background: "toolPendingBg",
		});
		await Promise.resolve();
		await Promise.resolve();
		return { component, settled: () => settled };
	}

	test("expanded shows the full box with a collapse marker", async () => {
		const { component } = await open();
		const shown = lines(component);
		expect(shown.length).toBeGreaterThan(5);
		expect(shown[0]).toContain("[-]");
		expect(shown.join("\n")).toContain("Enter allow");
	});

	test("alt+m collapses to a single row that names the question", async () => {
		const { component } = await open();
		component.handleInput("\x1bm");
		const shown = lines(component, 100);
		expect(shown).toHaveLength(1);
		expect(shown[0]).toContain("DANGEROUS");
		expect(shown[0]).toContain("Run bash command");
		expect(shown[0]).toContain("click or alt+m to expand");
	});

	test("a narrow terminal truncates the summary and keeps the row within the width", async () => {
		const { component } = await open();
		component.handleInput("\x1bm");
		for (const width of [40, 20, 8]) {
			const shown = lines(component, width);
			expect(shown).toHaveLength(1);
			expect(tui.visibleWidth(shown[0])).toBeLessThanOrEqual(width);
		}
	});

	test("a collapsed dialog ignores the answer keys", async () => {
		const { component, settled } = await open();
		component.handleInput("\x1bm");
		component.handleInput("\r");
		component.handleInput("\x1b");
		expect(settled()).toBe("unset");
		// Still collapsed and answerable after expanding again.
		component.handleInput("\x1bm");
		expect(lines(component).length).toBeGreaterThan(1);
		component.handleInput("\r");
		expect(settled()).toBe(true);
	});

	test("clicking the collapsed row expands it", async () => {
		const { component } = await open();
		component.handleInput("\x1bm");
		const click = (x: number, y: number, width = 60) => ({
			type: "click",
			button: "left",
			x,
			y,
			screenX: x,
			screenY: y,
			width,
			height: 1,
			shift: false,
			alt: false,
			ctrl: false,
		});
		expect(component.handleMouse(click(10, 0))).toEqual({ handled: true });
		expect(lines(component).length).toBeGreaterThan(1);
		// Clicking inside the body does not collapse again.
		expect(component.handleMouse(click(10, 3))).toBeUndefined();
		// The marker at the right end of the top rule does.
		expect(component.handleMouse(click(58, 0))).toEqual({ handled: true });
		expect(lines(component)).toHaveLength(1);
	});
});

describe("ask_question dialog collapse", () => {
	async function open() {
		let component: any;
		let settled: any = "unset";
		const ui = fakeCtx(
			(c) => {
				component = c;
			},
			(value) => {
				settled = value;
			},
		).ui;
		void askViaUI(
			{
				question: "Which database should the new service use?",
				mode: "single",
				options: [{ label: "Postgres" }, { label: "SQLite" }, { label: "DuckDB" }],
				allowOther: true,
				minSelect: 1,
				maxSelect: 0,
			},
			{ ui },
		);
		await Promise.resolve();
		await Promise.resolve();
		return { component, settled: () => settled };
	}

	test("alt+m collapses to the question and the mode", async () => {
		const { component } = await open();
		component.handleInput("\x1bm");
		const shown = lines(component, 100);
		expect(shown).toHaveLength(1);
		expect(shown[0]).toContain("Which database should the new service use?");
		expect(shown[0]).toContain("one choice");
		expect(shown[0]).toContain("click or alt+m to expand");
	});

	test("a collapsed dialog ignores Enter, so nothing is chosen unseen", async () => {
		const { component, settled } = await open();
		component.handleInput("\x1bm");
		component.handleInput("\r");
		expect(settled()).toBe("unset");
		component.handleInput("\x1bm");
		component.handleInput("\r");
		expect(settled()).toEqual({ answers: ["Postgres"], cancelled: false, got_custom: false });
	});

	test("Esc cancels even while the dialog is collapsed", async () => {
		const { component, settled } = await open();
		component.handleInput("\x1bm");
		expect(lines(component, 100)).toHaveLength(1);
		component.handleInput("\x1b");
		expect(settled()).toEqual({ answers: [], cancelled: true, got_custom: false });
	});

	test("a half-typed custom answer survives collapsing", async () => {
		const { component } = await open();
		// "Type something..." is the last row; Enter opens its editor.
		component.handleInput("\x1b[B");
		component.handleInput("\x1b[B");
		component.handleInput("\x1b[B");
		component.handleInput("\r");
		for (const char of "sqlite") component.handleInput(char);
		component.handleInput("\x1bm");
		expect(lines(component, 100)[0]).toContain("draft kept");
		component.handleInput("\x1bm");
		expect(lines(component, 100).join("\n")).toContain("sqlite");
	});

	test("a resize re-renders the collapsed row at the new width", async () => {
		const { component } = await open();
		component.handleInput("\x1bm");
		expect(widths(component, 100)).toEqual([100]);
		expect(widths(component, 40)).toEqual([40]);
	});
});
