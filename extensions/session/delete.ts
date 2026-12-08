import * as fs from "node:fs/promises";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function deleteSessionExtension(pi: ExtensionAPI): void {
	pi.registerCommand("delete", {
		description: "Delete the current session transcript after confirmation",
		handler: async (_args, ctx) => {
			const sessionFile = ctx.sessionManager.getSessionFile();
			if (!sessionFile) {
				ctx.ui.notify("This session has no saved transcript to delete.", "warning");
				return;
			}
			if (!ctx.hasUI) {
				ctx.ui.notify("Deleting a session requires interactive confirmation.", "error");
				return;
			}
			const confirmed = await ctx.ui.confirm(
				"Delete this session permanently?",
				`This permanently removes the transcript file and cannot be undone.\n${sessionFile}\n\nPi will exit after deletion.`,
			);
			if (!confirmed) {
				ctx.ui.notify("Session deletion canceled.", "info");
				return;
			}

			try {
				await fs.unlink(sessionFile);
				ctx.ui.notify("Session transcript deleted. Pi will now exit.", "info");
				ctx.shutdown();
			} catch (error) {
				ctx.ui.notify(
					`The session transcript could not be deleted: ${error instanceof Error ? error.message : String(error)}`,
					"error",
				);
			}
		},
	});
}
