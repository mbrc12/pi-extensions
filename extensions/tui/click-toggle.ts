/**
 * Click toggles for transcript components whose host only handles Ctrl+O.
 *
 * Pi already wraps tool cards, compaction/branch summaries, skill blocks, and
 * plain thinking blocks in click handling. Custom messages, custom entries, and
 * interactive bash output have `setExpanded()` but no mouse handler, so a click
 * currently does nothing. These prototype shims add the missing click toggle
 * without touching node_modules.
 *
 * Custom entries (`CustomEntryComponent`) are not exported from the host
 * package, so they stay keyboard-only until Pi adds click handling itself. The
 * current entry renderer (`models/tool-summary.ts`) is not collapsible.
 */

import {
	BashExecutionComponent,
	CustomMessageComponent,
	type ExtensionAPI,
} from "@earendil-works/pi-coding-agent";

type MouseEventLike = {
	type?: string;
	button?: string;
	y?: number;
	height?: number;
};

type ClickHandler = ((event: any) => unknown) | undefined;

/** A component prototype that inherits `Container.handleMouse`. */
type MouseTarget = {
	handleMouse?: ClickHandler;
	_expanded?: boolean;
	expanded?: boolean;
	setExpanded(expanded: boolean): void;
};

function isLeftClick(event: MouseEventLike): boolean {
	return event.type === "click" && event.button === "left";
}

function withinBounds(event: MouseEventLike): boolean {
	return typeof event.y !== "number" || typeof event.height !== "number"
		|| (event.y >= 0 && event.y < event.height);
}

/**
 * Wrap a prototype's `handleMouse`: let children handle the event first, then
 * toggle on an unhandled left click. Returns a restore function.
 */
function patchHandleMouse(target: MouseTarget, toggle: (self: MouseTarget) => void): () => void {
	const own = Object.hasOwn(target, "handleMouse");
	const original = target.handleMouse;

	target.handleMouse = function (this: MouseTarget, event: MouseEventLike) {
		const result = original?.call(this, event);
		if (result) return result;
		if (!isLeftClick(event) || !withinBounds(event)) return undefined;
		toggle(this);
		return { handled: true };
	};

	return () => {
		if (own) target.handleMouse = original;
		else delete target.handleMouse;
	};
}

export default function clickToggle(pi: ExtensionAPI): void {
	const restoreMessage = patchHandleMouse(
		CustomMessageComponent.prototype as unknown as MouseTarget,
		(self) => {
			self.setExpanded(!(self._expanded ?? false));
		},
	);

	const restoreBash = patchHandleMouse(
		BashExecutionComponent.prototype as unknown as MouseTarget,
		(self) => {
			self.setExpanded(!(self.expanded ?? false));
		},
	);

	pi.on("session_shutdown", () => {
		restoreMessage();
		restoreBash();
	});
}
