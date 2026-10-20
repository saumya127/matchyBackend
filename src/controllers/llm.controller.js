import { getLlmProvider, LLM_PROVIDERS } from "../config/llm.js";
import { encryptApiKey, maskApiKey, decryptApiKey } from "../services/llm-credentials.service.js";
import { GenericLlmClient, listProviderModels } from "../services/llm.service.js";

function findCredential(user, provider) {
  return (user.llmCredentials || []).find((credential) => credential.provider === provider);
}

export function listLlmProviders(request, response) {
  response.json(Object.entries(LLM_PROVIDERS).map(([id, config]) => {
    const credential = findCredential(request.user, id);
    return {
      id,
      label: config.label,
      defaultModel: config.defaultModel,
      configured: Boolean(credential),
      model: credential?.model || config.defaultModel,
      maskedApiKey: credential ? maskApiKey(decryptApiKey(credential.encryptedApiKey)) : null,
    };
  }));
}

export async function saveLlmCredential(request, response) {
  try {
    const provider = getLlmProvider(request.params.provider).id;
    const { apiKey, model } = request.body || {};
    if (typeof apiKey !== "string" || apiKey.trim().length < 8) {
      return response.status(400).json({ error: "A valid API key is required." });
    }

    const existing = findCredential(request.user, provider);
    const credential = existing || request.user.llmCredentials.create({ provider });
    credential.encryptedApiKey = encryptApiKey(apiKey.trim());
    credential.model = typeof model === "string" && model.trim() ? model.trim() : getLlmProvider(provider).defaultModel;
    credential.updatedAt = new Date();
    if (!existing) request.user.llmCredentials.push(credential);
    await request.user.save();
    return response.status(existing ? 200 : 201).json({
      provider,
      model: credential.model,
      maskedApiKey: maskApiKey(apiKey.trim()),
    });
  } catch (error) {
    return response.status(400).json({ error: error.message });
  }
}

export async function deleteLlmCredential(request, response) {
  try {
    const provider = getLlmProvider(request.params.provider).id;
    request.user.llmCredentials = request.user.llmCredentials.filter((credential) => credential.provider !== provider);
    await request.user.save();
    return response.status(204).end();
  } catch (error) {
    return response.status(400).json({ error: error.message });
  }
}

export async function callLlm(request, response) {
  try {
    const provider = getLlmProvider(request.body?.provider).id;
    const credential = findCredential(request.user, provider);
    if (!credential) return response.status(422).json({ error: `Configure your ${provider} API key first.` });
    const client = new GenericLlmClient(provider, decryptApiKey(credential.encryptedApiKey), request.body.model || credential.model);
    return response.json(await client.complete(request.body.messages));
  } catch (error) {
    return response.status(error.message.includes("Unsupported LLM provider") ? 400 : 502).json({ error: error.message });
  }
}

export async function getProviderModels(request, response) {
  try {
    const provider = getLlmProvider(request.params.provider).id;
    const savedCredential = findCredential(request.user, provider);
    const apiKey = request.body?.apiKey || (savedCredential && decryptApiKey(savedCredential.encryptedApiKey));
    if (!apiKey) return response.status(422).json({ error: "Provide an API key before loading models." });
    const models = await listProviderModels(provider, apiKey);
    return response.json({ provider, models });
  } catch (error) {
    return response.status(error.message.includes("Unsupported LLM provider") ? 400 : 502).json({ error: error.message });
  }
}
