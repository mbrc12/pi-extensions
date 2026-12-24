/**
 * One-line collapse for dialogs opened with `ctx.ui.custom()`.
 *
 * Those dialogs render inside the editor slot, so a tall permission prompt or
 * question hides most of the transcript while it waits for an answer. These
 * helpers add a collapsed state with a clickable marker, so the reader can see
 * the conversation and bring the dialog back with the mouse (`alt+m` works in
 * regular mode, where pi never sees pointer input).
 *
 * Collapsed dialogs ignore answer keys: an Enter that answers a question the
 * reader cannot see is worse than a key that does nothing. Escape may still
 * cancel where the dialog supports it, and the toggle always works.
 */

import type { TuiMouseEvent } from "@earendil-works/pi-tui";
import { matchesKey, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

/** Key that collapses and expands the dialog, in every TUI mode. */
export const COLLAPSE_KEY = "alt+m";

/** Columns the clickable marker takes at the right end of the top rule. */
const TOGGLE_COLUMNS = 4;

/** Only the theme calls these helpers make; keeps tests free of a full theme. */
interface ThemeLike {
	fg(color: string, text: string): string;
	bold?(text: string): string;
}

function accent(theme: ThemeLike, text: string): string {
	return theme.fg("accent", (theme.bold ? theme.bold(text) : text) ?? text);
}

/** True when the raw input toggles the collapsed state. */
export function isCollapseKey(data: string): boolean {
	return matchesKey(data, COLLAPSE_KEY);
}

/**
 * Replace the right end of the dialog's top rule with a marker, so a click
 * there collapses the dialog the way a title-bar button would.
 */
export function withToggleMarker(rule: string, theme: ThemeLike): string {
	const width = visibleWidth(rule);
	// A rule narrower than the marker keeps its plain form; `alt+m` still works.
	if (width <= TOGGLE_COLUMNS) return rule;
	// No ellipsis: this cuts a rule, not prose.
	const body = truncateToWidth(rule, width - TOGGLE_COLUMNS, "");
	return body + accent(theme, "[-] ");
}

/** Minimum columns of summary that win over the expand hint. */
const MIN_SUMMARY_COLUMNS = 24;

/**
 * The single collapsed row: marker, one-line summary, and how to expand.
 * Truncated to the width and padded to fill it, so a dialog background colour
 * covers the whole row. The summary keeps priority: on a narrow terminal the
 * hint shrinks to the key alone, then drops out entirely.
 */
export function collapsedRow(summary: string, width: number, theme: ThemeLike): string {
	const head = `${accent(theme, "[+]")} `;
	const fullHint = `  ${theme.fg("dim", `click or ${COLLAPSE_KEY} to expand`)}`;
	const shortHint = `  ${theme.fg("dim", COLLAPSE_KEY)}`;
	const roomFor = (hint: string) => width - visibleWidth(head) - visibleWidth(hint);
	const tail =
		roomFor(fullHint) >= MIN_SUMMARY_COLUMNS
			? fullHint
			: roomFor(shortHint) >= MIN_SUMMARY_COLUMNS
				? shortHint
				: "";
	const room = Math.max(1, roomFor(tail));
	const line = head + truncateToWidth(summary, room, "…") + tail;
	const fitted = truncateToWidth(line, width);
	return fitted + " ".repeat(Math.max(0, width - visibleWidth(fitted)));
}

/**
 * True when a left click hits the toggle: the collapsed row itself, or the
 * marker at the right end of the expanded top rule.
 */
export function hitsToggle(event: TuiMouseEvent, collapsed: boolean): boolean {
	if (event.type !== "click" || event.button !== "left") return false;
	if (event.y !== 0) return false;
	return collapsed || event.x >= event.width - TOGGLE_COLUMNS;
}
