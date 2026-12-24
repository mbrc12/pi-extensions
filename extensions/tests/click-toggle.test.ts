import { afterAll, describe, expect, mock, test } from "bun:test";

const piDir =
	process.env.PI_CODING_AGENT_DIR ?? "/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent";
const dir = piDir.endsWith("/") ? piDir.slice(0, -1) : piDir;
const codingAgent = await import(`${dir}/dist/index.js?click-toggle`);
codingAgent.initTheme();
mock.module("@earendil-works/pi-coding-agent", () => codingAgent);

const { default: installClickToggle } = await import("../tui/click-toggle.ts?click-toggle");

const handlers = new Map<string, (...args: any[]) => unknown>();
installClickToggle({ on: (name: string, handler: (...args: any[]) => unknown) => handlers.set(name, handler) } as any);

afterAll(() => {
	handlers.get("session_shutdown")?.();
});

const clickEvent = (height: number, width = 80) => ({
	type: "click",
	button: "left",
	x: 1,
	y: 1,
	screenX: 1,
	screenY: 1,
	width,
	height,
	shift: false,
	alt: false,
	ctrl: false,
});

describe("click-toggle shim", () => {
	test("custom messages toggle expanded on a left click", () => {
		const renderer = (_message: unknown, options: { expanded: boolean }) => ({
			render: () => [options.expanded ? "expanded body" : "collapsed body"],
			invalidate: () => {},
		});
		const component = new codingAgent.CustomMessageComponent(
			{ customType: "note", content: "body" } as any,
			renderer as any,
		);
		const collapsed = component.render(80);
		expect(collapsed.join("\n")).toContain("collapsed body");
		expect(component.handleMouse(clickEvent(collapsed.length))).toEqual({ handled: true });
		expect(component.render(80).join("\n")).toContain("expanded body");
		expect(component.handleMouse(clickEvent(component.render(80).length))).toEqual({ handled: true });
		expect(component.render(80).join("\n")).toContain("collapsed body");
	});

	test("bash execution output toggles expanded on a left click", () => {
		const component = new codingAgent.BashExecutionComponent("echo hi", {
			requestRender: () => {},
			invalidate: () => {},
		} as any);
		component.appendOutput(Array.from({ length: 30 }, (_, index) => `line-${index + 1}`).join("\n"));
		component.setComplete(0, false, undefined, undefined, undefined);
		const collapsed = component.render(80);
		expect(component.expanded).toBe(false);
		expect(component.handleMouse(clickEvent(collapsed.length))).toEqual({ handled: true });
		expect(component.expanded).toBe(true);
		expect(component.render(80).length).toBeGreaterThan(collapsed.length);
		expect(component.handleMouse(clickEvent(component.render(80).length))).toEqual({ handled: true });
		expect(component.expanded).toBe(false);
	});
});
