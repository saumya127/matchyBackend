export const LLM_PROVIDERS = Object.freeze({
  openai: {
    label: "OpenAI",
    defaultModel: "gpt-4o-mini",
    endpoint: "https://api.openai.com/v1/chat/completions",
  },
  anthropic: {
    label: "Anthropic",
    defaultModel: "claude-3-5-haiku-latest",
    endpoint: "https://api.anthropic.com/v1/messages",
  },
  google: {
    label: "Google",
    defaultModel: "gemini-3.1-pro-preview",
    endpoint: "https://generativelanguage.googleapis.com/v1beta/models",
  },
  xai: {
    label: "xAI",
    defaultModel: "grok-3-mini",
    endpoint: "https://api.x.ai/v1/chat/completions",
  },
});

export function normalizeLlmModel(provider, model) {
  if (provider === "google" && model === "gemini-2.5-pro") return "gemini-3.1-pro-preview";
  return model;
}

export function getLlmProvider(provider) {
  const normalized = typeof provider === "string" ? provider.trim().toLowerCase() : "";
  const config = LLM_PROVIDERS[normalized];
  if (!config) throw new Error(`Unsupported LLM provider. Choose one of: ${Object.keys(LLM_PROVIDERS).join(", ")}.`);
  return { id: normalized, ...config };
}
