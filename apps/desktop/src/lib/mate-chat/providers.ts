// What the app knows about each model provider besides its mark: its name,
// whether the mark is one shape that takes whatever ink the surface wants,
// and how large the mark should be drawn to look the same size as the
// others. Pure, and shared with the iPhone app (README.md in this folder).
// The marks themselves are apps/web/public/providers/<id>.svg.

/** Marks that ship as a single currentColor shape and are painted in the surface's ink. */
export const MONO_PROVIDERS: ReadonlySet<string> = new Set(["anthropic", "openai", "qwen", "x-ai", "amazon", "xiaomi", "liquid", "thinkingmachines"]);

export const PROVIDER_NAMES: Record<string, string> = {
  casuro: "Casuro",
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  "x-ai": "xAI",
  moonshotai: "Moonshot",
  "z-ai": "Z.ai",
  qwen: "Qwen",
  meta: "Meta",
  mistralai: "Mistral",
  deepseek: "DeepSeek",
  inception: "Inception",
  amazon: "Amazon",
  stepfun: "StepFun",
  xiaomi: "Xiaomi",
  inclusionai: "inclusionAI",
  minimax: "MiniMax",
  upstage: "Upstage",
  nvidia: "NVIDIA",
  cohere: "Cohere",
  liquid: "Liquid AI",
  thinkingmachines: "Thinking Machines",
  kt: "KT",
  tencent: "Tencent",
};

/**
 * Optical size. Marks differ in how much of their box they fill, so the
 * same nominal size reads as several sizes. These factors were set by eye
 * against each other at 56px, and are the difference between a grid that
 * looks assembled and one that looks designed.
 */
const OPTICAL: Record<string, number> = {
  anthropic: 0.92,
  openai: 1,
  google: 0.88,
  "x-ai": 0.82,
  moonshotai: 0.94,
  "z-ai": 0.96,
  qwen: 1.08,
  meta: 0.9,
  mistralai: 0.9,
  deepseek: 1,
};

export function opticalSize(provider: string, size: number): number {
  return Math.round(size * (OPTICAL[provider] ?? 1));
}

export function providerName(provider: string): string {
  return PROVIDER_NAMES[provider] ?? provider;
}
