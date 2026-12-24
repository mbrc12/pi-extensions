/**
 * Thinking Tail Extension
 *
 * Shows the final five non-empty *displayed* lines of each thinking run in
 * Pi's native italic thinking style on a background taken from the active
 * theme: the custom-message panel inside the editor's integrated terminal, and
 * the pending-tool panel everywhere else. Both the collapsed tail and the
 * expanded block use Pi's muted thinking colour (the theme's gray) on that
 * panel. Lines are counted after word wrapping, so one long paragraph cannot
 * fill the whole fold, and the fold is rebuilt when the terminal width
 * changes. Ctrl+O expands every fold and tool card; clicking a thinking fold
 * toggles only that message. The tail updates as thinking streams and is
 * applied to restored historical messages too.
 */

import {
  AssistantMessageComponent,
  truncateToVisualLines,
} from "@earendil-works/pi-coding-agent";
import type {
  ExtensionAPI,
  Theme,
  ThemeBg,
} from "@earendil-works/pi-coding-agent";

/** Number of non-empty displayed (wrapped) lines kept in the fold. */
const TAIL_LINES = 5;

type ContentBlock = {
  type: string;
  thinking?: string;
  [key: string]: unknown;
};

type AssistantMessageLike = {
  content: ContentBlock[];
  [key: string]: unknown;
};

type ComponentLike = {
  lastMessage?: AssistantMessageLike;
  outputPad?: number;
  contentContainer?: {
    children?: unknown[];
  };
};

type ThinkingMarkdownLike = {
  defaultTextStyle?: {
    italic?: boolean;
    color?: unknown;
    bgColor?: (text: string) => string;
  };
  invalidate?: () => void;
};

type ThinkingMouseRegion = {
  child?: unknown;
  onMouse?: (event: { type?: string; button?: string }) => unknown;
};

type MouseEventLike = {
  type?: string;
  button?: string;
  y?: number;
  width?: number;
  height?: number;
};

/**
 * Editors set TERM_PROGRAM=vscode in their integrated terminal (VS Code, VSCodium
 * and forks); vscode-theme.ts keys its theme switch off the same variable.
 */
const IN_EDITOR_TERMINAL = process.env.TERM_PROGRAM === "vscode";

// Backgrounds come from the active Pi theme, so the fold follows the selected
// theme instead of carrying hard-coded ANSI colours.
const EDITOR_THINKING_BACKGROUND_TOKEN: ThemeBg = "customMessageBg";
const DEFAULT_THINKING_BACKGROUND_TOKEN: ThemeBg = "toolPendingBg";
const THINKING_BACKGROUND_TOKEN = IN_EDITOR_TERMINAL
  ? EDITOR_THINKING_BACKGROUND_TOKEN
  : DEFAULT_THINKING_BACKGROUND_TOKEN;

function thinkingBackground(text: string): string {
  return uiRef ? uiRef.theme.bg(THINKING_BACKGROUND_TOKEN, text) : text;
}

/** Pi's native muted thinking colour, used in both fold states. */
function thinkingText(text: string): string {
  return uiRef ? uiRef.theme.fg("thinkingText", text) : text;
}

/** Add a full-width themed background and readable text to the thinking Markdown. */
function applyThinkingStyle(component: ComponentLike, onToggle: () => void): void {
  for (const child of component.contentContainer?.children ?? []) {
    // Pi wraps the thinking Markdown in a MouseRegion; look through it.
    const region = child as ThinkingMouseRegion;
    const inner = region.child ?? child;
    const markdown = inner as ThinkingMarkdownLike;
    const style = markdown.defaultTextStyle;
    // Native thinking Markdown is the only assistant child with the italic
    // style; hidden labels and regular text have none.
    if (!style?.italic) continue;

    // Pi's own click handler toggles its per-run hidden override, which only
    // hides the fold behind a label. Clicking this fold should expand/collapse
    // it the same way Ctrl+O does. Install this before the colour check so a
    // theme without an explicit thinking colour still gets the click toggle.
    if (typeof region.onMouse === "function") {
      region.onMouse = (event) => {
        if (event.type !== "click" || event.button !== "left") return undefined;
        onToggle();
        return { handled: true };
      };
    }

    if (!style.color) continue;
    style.bgColor = thinkingBackground;
    // Keep the native gray thinking colour in both states.
    style.color = thinkingText;
    markdown.invalidate?.();
  }
}

// Minimal slice of ExtensionUIContext needed for theming the fold.
type StatusUI = {
  getToolsExpanded(): boolean;
  setToolsExpanded(expanded: boolean): void;
  readonly theme: Theme;
};

// Raw messages are per component. Ctrl+O sets the global default and calls
// setExpanded() on every transcript child; a click stores a per-component
// override so one thinking fold can open without expanding unrelated output.
const rawMessages = new WeakMap<object, AssistantMessageLike>();
const expandedOverrides = new WeakMap<object, boolean>();
// Width the component was last rendered at, and the width its current children
// were folded for. A mismatch means the fold is stale, e.g. after a resize.
const lastRenderWidth = new WeakMap<object, number>();
const foldedWidth = new WeakMap<object, number | undefined>();

// Latest interactive UI context, captured on session_start so the
// prototype-level overrides (which have no ctx) can still theme the fold. One
// extension instance serves all sessions in a process.
let uiRef: StatusUI | undefined;
// Global expand state, for new components and streaming updates that do not
// pass through setExpanded().
let currentExpanded = false;

function isExpanded(component: ComponentLike): boolean {
  return expandedOverrides.get(component) ?? currentExpanded;
}

/**
 * Tail by newlines only. Used before the first render supplies a width, when
 * the number of displayed lines is still unknown.
 */
function logicalTailOf(text: string): string {
  return text
    .split("\n")
    .filter((line) => line.trim())
    .slice(-TAIL_LINES)
    .join("\n");
}

/** Last non-empty displayed lines of `text` at `contentWidth`, at most TAIL_LINES. */
function lastDisplayedLines(text: string, contentWidth: number): string[] {
  // Ask for only the lines we need, widening the window if blank lines eat
  // into the slice.
  let take = TAIL_LINES;
  for (;;) {
    const { visualLines, skippedCount } = truncateToVisualLines(
      text,
      take,
      contentWidth,
      0,
      "end",
    );
    const kept = visualLines
      .filter((line) => Boolean(line.trim()))
      .map((line) => line.trimEnd());
    if (kept.length >= TAIL_LINES || skippedCount === 0) {
      return kept.slice(-TAIL_LINES);
    }
    take *= 2;
  }
}

/**
 * Tail by displayed lines at the given render width. Wrapping mirrors Pi's
 * Markdown: the text is laid out at `width`, less `paddingX` on each side, and
 * pi-tui narrows that padding on very narrow terminals.
 */
function displayedTailOf(text: string, width: number, paddingX: number): string {
  const pad = Math.min(paddingX, Math.max(0, Math.floor((width - 1) / 2)));
  const contentWidth = Math.max(1, width - pad * 2);

  // This runs for every streamed token, so re-wrap only a bounded trailing
  // slice. The extra lines absorb the partial line where the slice starts;
  // the kept lines are unaffected by anything before them.
  const slack = TAIL_LINES + 3;
  const sliceStart = text.length - contentWidth * slack;
  if (sliceStart > 0) {
    const tail = lastDisplayedLines(text.slice(sliceStart), contentWidth);
    // A blank-heavy or line-broken tail can hide lines; retry on the full text.
    if (tail.length === TAIL_LINES) return tail.join("\n");
  }

  return lastDisplayedLines(text, contentWidth).join("\n");
}

/** Tail whose wrapping depends on the component's last rendered width. */
function tailOf(component: ComponentLike, text: string): string {
  const width = lastRenderWidth.get(component);
  if (width === undefined) return logicalTailOf(text);
  return displayedTailOf(text, width, component.outputPad ?? 1);
}

export default function (pi: ExtensionAPI) {
  const proto = AssistantMessageComponent.prototype as unknown as Record<string, unknown>;
  const originalUpdateContent = proto.updateContent as (
    this: ComponentLike,
    message: AssistantMessageLike,
  ) => void;
  const hadOwnSetExpanded = Object.hasOwn(proto, "setExpanded");
  const originalSetExpanded = proto.setExpanded;
  const hadOwnHandleMouse = Object.hasOwn(proto, "handleMouse");
  const originalHandleMouse = proto.handleMouse as
    | ((this: ComponentLike, event: MouseEventLike) => unknown)
    | undefined;
  /** True when a click lands on a thinking run in this assistant message. */
  function hitsThinking(component: ComponentLike, event: MouseEventLike): boolean {
    if (event.type !== "click" || event.button !== "left") return false;
    const width = event.width ?? lastRenderWidth.get(component) ?? 80;
    const y = event.y;
    let top = 0;
    for (const child of component.contentContainer?.children ?? []) {
      const region = child as ThinkingMouseRegion;
      const inner = region.child ?? child;
      const style = (inner as ThinkingMarkdownLike).defaultTextStyle;
      const renderer = child as { render?: (w: number) => string[] };
      const height = typeof renderer.render === "function" ? renderer.render(width).length : 0;
      if (y !== undefined && y >= top && y < top + height) return Boolean(style?.italic);
      top += height;
    }
    return false;
  }
  /** Toggle only this thinking fold, leaving tool cards and other folds alone. */
  function toggleContent(component: ComponentLike): void {
    expandedOverrides.set(component, !isExpanded(component));
    const raw = rawMessages.get(component) ?? component.lastMessage;
    if (raw) updateContent.call(component, raw);
  }

  /**
   * Feed Pi's normal renderer a view-only copy of the message. Thinking stays
   * type="thinking", preserving Pi's native gray italic styling; only its
   * visible text is folded while collapsed.
   */
  function updateContent(this: ComponentLike, message: AssistantMessageLike): void {
    // Keep the untouched message. The original renderer records the view copy
    // as lastMessage, so restore the raw one below for later Ctrl+O expansion.
    rawMessages.set(this, message);
    const expanded = isExpanded(this);
    const content: ContentBlock[] = [];

    for (let i = 0; i < message.content.length; i++) {
      const block = message.content[i]!;
      if (block.type !== "thinking") {
        content.push(block);
        continue;
      }

      // Pi normally renders adjacent thinking chunks as one block. Fold the
      // whole run, rather than independently showing five lines per chunk.
      const run: ContentBlock[] = [];
      while (i < message.content.length && message.content[i]!.type === "thinking") {
        run.push(message.content[i]!);
        i++;
      }
      i--; // The outer loop advances past this run.

      if (expanded) {
        content.push(...run);
      } else {
        const fullText = run
          .map((part) => part.thinking?.trim())
          .filter((part): part is string => Boolean(part))
          .join("\n\n");

        if (!fullText) {
          // Keep empty/signature-only blocks intact; Pi's normal renderer knows
          // how to handle them.
          content.push(...run);
        } else {
          // One native thinking block showing just the tail fold. The collapse
          // signal now lives in the footer status item instead of an inline hint.
          content.push({
            ...run[0]!,
            thinking: tailOf(this, fullText),
          });
        }
      }

      // Leave one blank line before the next text or tool output. Do not add
      // it while thinking is still streaming by itself.
      if (i + 1 < message.content.length) {
        content.push({ type: "text", text: "\n" });
      }
    }

    originalUpdateContent.call(this, { ...message, content });
    applyThinkingStyle(this, () => toggleContent(this));

    // Critical: retain the raw message for invalidate(), theme changes, and
    // setExpanded(). Without this, Ctrl+O can only re-expand the tail itself.
    this.lastMessage = message;
    // Remember which width these children were folded for, so render() can
    // rebuild them once when the terminal is resized.
    foldedWidth.set(this, lastRenderWidth.get(this));
  }

  proto.updateContent = updateContent;

  const originalRender = proto.render as (this: ComponentLike, width: number) => string[];

  /**
   * Track the render width and refold stale tails. Width is only known while
   * rendering, so the fold is rebuilt here the first time each component is
   * rendered and again whenever the terminal width changes.
   */
  function render(this: ComponentLike, width: number): string[] {
    lastRenderWidth.set(this, width);
    const raw = rawMessages.get(this) ?? this.lastMessage;
    if (raw && !isExpanded(this) && foldedWidth.get(this) !== width) {
      updateContent.call(this, raw);
    }
    return originalRender.call(this, width);
  }

  proto.render = render;

  // Pi calls setExpanded() on transcript children when Ctrl+O toggles tool
  // output. Adding this method makes thinking messages participate too.
  proto.setExpanded = function (this: ComponentLike, expanded: boolean): void {
    // Pi calls this for every expandable child when Ctrl+O changes. Set the
    // shared mode first so the update below, and any later streaming message,
    // uses the same expansion state, and record the explicit state on this card.
    currentExpanded = expanded;
    expandedOverrides.set(this, expanded);

    const raw = rawMessages.get(this) ?? this.lastMessage;
    if (raw) updateContent.call(this, raw);
  };

  // Capture the click at the transcript component before Pi's inner thinking
  // MouseRegion can turn it into its per-run hide/show override. This is a
  // fallback for any renderer path where the inner region was recreated.
  proto.handleMouse = function (this: ComponentLike, event: MouseEventLike): unknown {
    if (hitsThinking(this, event)) {
      toggleContent(this);
      return { handled: true };
    }
    return originalHandleMouse?.call(this, event);
  };

  pi.on("session_start", (_event, ctx) => {
    // Capture the interactive UI for the prototype-level overrides.
    uiRef = ctx.ui;
    currentExpanded = ctx.ui.getToolsExpanded();

    // Reapply the current Ctrl+O state to every historical assistant
    // component; chat history was just rebuilt before session_start.
    ctx.ui.setToolsExpanded(currentExpanded);
  });

  pi.on("session_shutdown", () => {
    proto.updateContent = originalUpdateContent;
    proto.render = originalRender;
    if (hadOwnSetExpanded) {
      proto.setExpanded = originalSetExpanded;
    } else {
      delete proto.setExpanded;
    }
    if (hadOwnHandleMouse) {
      proto.handleMouse = originalHandleMouse;
    } else {
      delete proto.handleMouse;
    }
    uiRef = undefined;
  });
}
