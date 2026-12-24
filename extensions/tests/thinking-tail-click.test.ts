import { describe, expect, mock, test } from "bun:test";

const piDir =
	process.env.PI_CODING_AGENT_DIR ?? "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent";
const dir = piDir.endsWith("/") ? piDir.slice(0, -1) : piDir;
const codingAgent = await import(`${dir}/dist/index.js?thinking-tail`);
codingAgent.initTheme();
mock.module("@earendil-works/pi-coding-agent", () => codingAgent);

const { default: installThinkingTail } = await import("../tui/thinking-tail.ts?thinking-tail");

describe("thinking-tail click", () => {
	test("clicking the folded thinking toggles expansion like Ctrl+O", () => {
		const handlers = new Map<string, (...args: any[]) => unknown>();
		const setCalls: boolean[] = [];
		const colorKeys: string[] = [];
		let globalExpanded = false;
		const theme = {
			fg: (color: string, text: string) => { colorKeys.push(color); return text; },
			bg: (_color: string, text: string) => text,
			italic: (text: string) => text,
			bold: (text: string) => text,
		};
		installThinkingTail({
			on: (name: string, handler: (...args: any[]) => unknown) => handlers.set(name, handler),
		} as any);
		handlers.get("session_start")?.(undefined, {
			ui: {
				getToolsExpanded: () => globalExpanded,
				setToolsExpanded: (expanded: boolean) => {
					// Mirror InteractiveMode: same value is a no-op.
					if (expanded === globalExpanded) return;
					globalExpanded = expanded;
					setCalls.push(expanded);
				},
				theme,
			},
		});

		try {
			const message = {
				role: "assistant",
				content: [{ type: "thinking", thinking: `start ${"detail ".repeat(300)} end` }],
				stopReason: "stop",
			};
			const component = new codingAgent.AssistantMessageComponent(message as any, false);
			const rendered = () => component.render(80).join(" ");
			const collapsed = rendered();
			expect(collapsed).toContain("detail");
			expect(collapsed).not.toContain("start detail");
			expect(colorKeys).toContain("thinkingText");
			expect(colorKeys).not.toContain("text");

			// Click through the component handleMouse path used by the transcript.
			colorKeys.length = 0;
			const click = () => component.handleMouse({
				type: "click", button: "left", x: 2, y: 1, width: 80, height: component.render(80).length,
			});
			expect(click()).toEqual({ handled: true });
			// Clicking a thinking fold is local: it must not toggle tool cards.
			expect(globalExpanded).toBe(false);
			expect(setCalls).toEqual([]);
			expect(rendered()).toContain("start detail");
			expect(rendered()).not.toContain("Thinking...");
			expect(colorKeys).toContain("thinkingText");
			expect(colorKeys).not.toContain("text");

			// Clicking again returns to the tail with the same colour.
			colorKeys.length = 0;
			expect(click()).toEqual({ handled: true });
			expect(globalExpanded).toBe(false);
			expect(rendered()).not.toContain("start detail");
			expect(colorKeys).toContain("thinkingText");
			expect(colorKeys).not.toContain("text");

			// A global Ctrl+O state change still overrides the local fold.
			globalExpanded = true;
			component.setExpanded(true);
			expect(rendered()).toContain("start detail");
			component.setExpanded(false);
			expect(rendered()).not.toContain("start detail");
		} finally {
			handlers.get("session_shutdown")?.();
		}
	});
});
