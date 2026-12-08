export const OPENAI_FAST_MODE_ENV = "PI_OPENAI_FAST_MODE";

/** `fast` maps to the API's `priority` tier; `ultrafast` is the access-controlled tier. */
export type FastTier = "fast" | "ultrafast";

export function isOpenAICodexProvider(provider: string): boolean {
	return /^openai-codex(?:-\d+)?$/.test(provider);
}

/**
 * Models the ultrafast tier is served for. Ultrafast is access-controlled and
 * model-specific, so every other model falls back to the priority tier.
 */
const ULTRAFAST_MODELS = new Set(["gpt-6.2-sol"]);

export function supportsUltrafast(modelId: string | undefined): boolean {
	if (!modelId) return false;
	const bare = modelId.slice(modelId.lastIndexOf("/") + 1);
	return ULTRAFAST_MODELS.has(bare);
}

export function isOpenAICodexModel(model: string | undefined): boolean {
	if (!model) return false;
	const separator = model.indexOf("/");
	if (separator <= 0) return false;
	return isOpenAICodexProvider(model.slice(0, separator));
}

/**
 * Read a tier from the environment variable. `1` is the legacy value written by
 * older sessions and means fast mode.
 */
export function parseFastTier(value: string | undefined): FastTier | undefined {
	switch (value?.trim().toLowerCase()) {
		case "1":
		case "fast":
		case "priority":
			return "fast";
		case "ultrafast":
		case "ultra":
			return "ultrafast";
		default:
			return undefined;
	}
}

export function subagentEnvironment(
	model: string | undefined,
	source: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
	const env = { ...source };
	const tier = parseFastTier(source[OPENAI_FAST_MODE_ENV]);
	if (!tier || !isOpenAICodexModel(model)) {
		delete env[OPENAI_FAST_MODE_ENV];
	} else {
		env[OPENAI_FAST_MODE_ENV] = tier;
	}
	return env;
}
