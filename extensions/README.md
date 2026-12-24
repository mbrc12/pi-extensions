# Extensions

Custom extensions for [pi](https://pi.dev/). The source lives here; `~/.pi/agent/extensions` is a
symlink to this folder.

| Extension | Purpose |
|---|---|
| `tui/banner` | Replaces the startup header and resource listing with two compact lines |
| `tui/code-block-box` | Draws fenced assistant code in a single-line Unicode box |
| `tui/codemode-compact` | Collapses codemode calls to one line each; click or `Ctrl+O` expands |
| `tui/click-toggle` | Adds click expand/collapse to custom messages and bash execution output |
| `tui/image-links` | Adds a clickable link for images a tool returns (tmux drops inline images) |
| `tui/minimal-tools` | Compact rendering for built-in tools: truncated commands, bare paths |
| `tui/odin-highlight` | Adds Odin syntax highlighting for `odin` fenced blocks |
| `tui/prompt-prefix` | Puts a `»` before the editor prompt |
| `tui/statusline` | Replaces the footer with cwd, tokens, speed, model, cost, and limits |
| `tui/thinking-tail` | Shows only the last 5 displayed lines of long thinking blocks |
| `tui/vscode-theme` | Switches theme inside a VS Code terminal without touching global settings |
| `tools/ask-question` | `ask_question` dialog: single-choice, multi-choice, or free text. `alt+m` (or the `[-]` marker) collapses it to one row |
| `tools/deslop` | `deslop` rewrites text or a file into readable prose: measures it against a 43-rule pack, rewrites only the failing sections, keeps every fact and link, re-measures, and keeps the better version. Also `/deslop` for the last answer |
| `tools/consult` | `consult`: search, list, and summarize other Pi sessions, or this session's branch with `self: true` |
| `tools/export-md` | `/export-md` writes the session branch as a Markdown transcript |
| `tools/permissions` | Classifies and approves tool calls (`allow`, `classify`, `ask`). The approval dialog collapses to one row with `alt+m` |
| `tools/py-explore` | `py_explore` runs read-only Python, gated by deny-list and LLM check, killed at the required timeout and memory limits |
| `tools/self_compact` | `self_compact` lets the model compact at a boundary it chooses, with a note |
| `tools/task-backgrounder` | `task_start`/`status`/`stop`/`clear` run commands in detached tmux |
| `tools/web-use` | `web_use` search and fetch over DDG, Exa, and curl backends |
| `agents/subagent` | `subagent` delegation in single, parallel, and chain modes |
| `agents/background-subagent` | `background_subagent` runs one agent without blocking the caller |
| `agents/multiagent` | `multiagent` manages persistent named operators |
| `agents/tmux-session` | `/tmux-session [on\|off\|status\|attach]` opens a per-session tmux workspace with one live pane per subagent and operator; off by default, and the session that opens it closes it on shutdown |
| `models/codex-account-alias` | Adds `openai-codex-2` as a second Codex OAuth account |
| `models/fast` | `/fast` cycles the OpenAI service tier: off, fast (priority), ultrafast (only served for `gpt-6.2-sol`, other models fall back to priority) |
| `models/profile` | `/profile` limits usable models to a named allow-list |
| `models/provider-status` | Adds Codex and opencode-go usage limits to the statusline |
| `models/tool-summary` | One muted `Tool: <summary>` line after each tool turn |
| `session/cleanup` | `/cleanup` tells the model to stop and clean up session resources |
| `session/btw` | `/btw [question]` explains recent work, or answers a question about it, in an Esc-dismissable overlay that stays out of the model context. It sends the whole active session context and may call `read`, `grep`, `find`, `ls`, `web_use`, and `consult` when the context is not enough |
| `session/exit-alias` | `/exit` alias for `/quit` |
| `session/notify-on-idle` | Desktop notification when your prompt settles, and when a prompt waits on you. Children stay silent via `PI_NOTIFY=off` |
| `session/rename` | `/rename [hint]` proposes session names from broadest to narrowest and asks you to pick one |
| `shared/` | Imported helpers: model config, fast-mode, notification gate, dialog collapse |
| `model-config.json` | Model fallback lists and profiles used by the extensions above |

## Disabled

`extensions/disabled/` is the only disable mechanism. A file there is never loaded because no
`package.json` lists it, and it stays in git so the reason survives a fresh checkout. To re-enable
one, move it back into its topic folder and add it to that folder's `pi.extensions` array.

- `disabled/memory-store/` — `memory_search`, `memory_add`, `memory_remove`, `memory_update` and the `/memory-*` commands: SQLite + FTS5 with LLM rerank. Disabled by the user; the store at `~/.pi/agent/memory-store/` is untouched. To re-enable, move the folder back to `tools/` and add `./memory-store/index.ts` to `tools/package.json`.
- `disabled/notes.ts` — scratch notes panel; superseded by the memory store.
- `disabled/plan-mode.ts` — deny-by-default plan mode; reference only, it imports a missing `./types`.
- `disabled/plan-mode.test.ts` — tests for plan mode.
- `disabled/quiet-tool-toggle.ts` — suppresses the "Tool output: expanded/collapsed" rows.
- `disabled/quiz.ts` — `quiz` tool that grades an inline answer.
- `disabled/recap.ts` — "Now" and "Next" recap widget after 30s idle.
- `disabled/style-guard.ts` — rewrites dense final answers through a second pass.
- `disabled/working-indicator.ts` — ping-pong loader with tool activity and dry one-liners; the statusline now carries the spinner and elapsed time.
- `disabled/todo-list.ts` — `todo` tool and `/todo-*` commands with optional per-turn injection.

- `multiagent` tries the configured capability models in order. It retries a failed request only before the operator has used any tools; otherwise it reports the failure without replaying the assignment.

Run the tests with `cd ~/dev/pi/extensions && bun test`.
