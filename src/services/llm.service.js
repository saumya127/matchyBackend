import { decryptApiKey } from "./llm-credentials.service.js";
import { getLlmProvider, normalizeLlmModel } from "../config/llm.js";
import { LLM_SYSTEM_PROMPT } from "../config/constants.js";

const REQUEST_TIMEOUT_MS = 120_000;

function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("At least one LLM message is required.");
  }
  return messages.map((message) => {
    if (!["user", "assistant", "system"].includes(message?.role) || typeof message.content !== "string") {
      throw new Error("Each LLM message requires a valid role and string content.");
    }
    return { role: message.role, content: message.content };
  });
}

function extractContent(provider, body) {
  if (provider === "anthropic") return body.content?.map((part) => part.text || "").join("") || "";
  if (provider === "google") return body.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") || "";
  return body.choices?.[0]?.message?.content || "";
}

export class GenericLlmClient {
  constructor(provider, apiKey, model) {
    this.provider = getLlmProvider(provider);
    this.apiKey = apiKey;
    this.model = normalizeLlmModel(this.provider.id, model || this.provider.defaultModel);
  }

  async complete(messages, { jsonMode = false } = {}) {
    const normalizedMessages = validateMessages(messages);
    const injectedMessages = normalizedMessages.some((message) => message.role === "system")
      ? normalizedMessages
      : [{ role: "system", content: LLM_SYSTEM_PROMPT }, ...normalizedMessages];
    const request = this.buildRequest(injectedMessages, { jsonMode });
    const response = await fetch(request.url, { ...request.options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(body.error?.message || body.error?.[0]?.message || "The LLM provider rejected the request.");
      error.statusCode = response.status;
      throw error;
    }
    return { provider: this.provider.id, model: this.model, content: extractContent(this.provider.id, body), raw: body };
  }

  buildRequest(messages, { jsonMode = false } = {}) {
    if (this.provider.id === "anthropic") {
      const system = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n");
      return {
        url: this.provider.endpoint,
        options: {
          method: "POST",
          headers: { "content-type": "application/json", "x-api-key": this.apiKey, "anthropic-version": "2023-06-01" },
          body: JSON.stringify({
            model: this.model,
            max_tokens: 4096,
            system,
            messages: messages.filter((message) => message.role !== "system"),
          }),
        },
      };
    }
    if (this.provider.id === "google") {
      const contents = messages.filter((message) => message.role !== "system").map((message) => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }],
      }));
      const system = messages.filter((message) => message.role === "system").map((message) => ({ text: message.content }));
      return {
        url: `${this.provider.endpoint}/${this.model}:generateContent?key=${encodeURIComponent(this.apiKey)}`,
        options: {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...(system.length ? { systemInstruction: { parts: system } } : {}),
            contents,
            ...(jsonMode ? { generationConfig: { responseMimeType: "application/json" } } : {}),
          }),
        },
      };
    }
    return {
      url: this.provider.endpoint,
      options: {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({ model: this.model, messages, ...(jsonMode ? { response_format: { type: "json_object" } } : {}) }),
      },
    };
  }
}

export async function listProviderModels(providerId, apiKey) {
  const provider = getLlmProvider(providerId);
  let url;
  let headers = {};

  if (provider.id === "google") {
    url = provider.endpoint + `?key=${encodeURIComponent(apiKey)}`;
  } else if (provider.id === "anthropic") {
    url = "https://api.anthropic.com/v1/models";
    headers = { "x-api-key": apiKey, "anthropic-version": "2023-06-01" };
  } else {
    url = provider.endpoint.replace("/chat/completions", "/models");
    headers = { authorization: `Bearer ${apiKey}` };
  }

  const response = await fetch(url, { headers });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.error?.message || body.message || "The provider could not return its models.");
  }

  if (provider.id === "google") {
    return (body.models || [])
      .filter((model) => model.supportedGenerationMethods?.includes("generateContent"))
      .map((model) => model.name.replace(/^models\//, ""));
  }
  return (body.data || []).map((model) => model.id).filter(Boolean);
}
