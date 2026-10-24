import { getLlmProvider, LLM_PROVIDERS, normalizeLlmModel } from "../config/llm.js";
import { encryptApiKey, maskApiKey, decryptApiKey } from "../services/llm-credentials.service.js";
import { GenericLlmClient, listProviderModels } from "../services/llm.service.js";
import { Job } from "../models/job.model.js";

const RESUME_DIFF_SYSTEM_PROMPT = `You are a surgical Resume Keyword & ATS Optimization Engine for .tex (LaTeX) and .txt resumes.
Your ONLY job is to suggest targeted, minimal replacements that naturally weave missing keywords and skills from the Job Description into the user's existing resume bullets, project descriptions, or skills section.

STRICT RULES:
1. DO NOT regenerate the entire resume. Return ONLY the specific changes (diffs).
2. DO NOT alter the structure, document layout, preamble, section headers, or spacing of the resume.
3. For .tex files, PRESERVE all LaTeX commands and macros (e.g., \\resumeItem{...}, \\textbf{...}, \\item, \\emph{...}) and ensure every opening brace "{" has a matching closing brace "}". Escape special LaTeX characters (\\%, \\&, \\$, \\#, \\_) if you introduce them inside text.
4. "originalSubstring" MUST be copied character-for-character from the user's resume (WITHOUT the [Lxx] line prefix tag) so the backend can run an exact substring match.
5. Make bullets more compelling and ownership-oriented when the resume supports it: prefer precise action verbs such as "built", "owned", "designed", "implemented", or "led" over vague wording such as "helped" or "collaborated". Do not imply leadership or sole ownership when the original evidence does not support it.
6. Replace generic claims with concrete impact and measurable outcomes whenever the resume already contains evidence for them (counts, percentages, latency, revenue, users, scale, or time). Never invent numbers, metrics, employers, projects, responsibilities, or achievements. If a useful metric is missing, improve the wording without fabricating one.
7. Keep edits grounded in the user's existing projects and experience—inject relevant keywords from the Job Description where contextually appropriate or sharpen phrasing instead of inventing fake work history.
8. Respond ONLY with valid JSON matching this exact schema:
{
  "missingKeywordsFound": ["string"],
  "suggestions": [
    {
      "id": "patch_1",
      "lineNumber": 42,
      "section": "Projects | Experience | Skills",
      "targetContext": "Name of the project or role being modified",
      "originalSubstring": "Exact verbatim line or sentence from the resume without [Lxx] tag",
      "replacementSubstring": "The updated line or sentence with the keyword injected, keeping all LaTeX tags intact",
      "keywordsAdded": ["Redux"],
      "reasoning": "Brief 1-sentence explanation of why this keyword or sentence replacement fits here"
    }
  ]
}`;

const MANUAL_JOB_DESCRIPTION_MESSAGE =
  "Hey, please paste the job description—I'm not able to get it automatically. Just copy and paste the job description over here.";

function findCredential(user, provider) {
  return (user.llmCredentials || []).find((credential) => credential.provider === provider);
}

function findCredentials(user, provider) {
  return (user.llmCredentials || []).filter((credential) => credential.provider === provider);
}

export function listLlmProviders(request, response) {
  response.json(Object.entries(LLM_PROVIDERS).map(([id, config]) => {
    const credentials = findCredentials(request.user, id);
    const credential = credentials[0];
    return {
      id,
      label: config.label,
      defaultModel: config.defaultModel,
      configured: Boolean(credential),
      model: normalizeLlmModel(id, credential?.model || config.defaultModel),
      maskedApiKey: credential ? maskApiKey(decryptApiKey(credential.encryptedApiKey)) : null,
      credentials: credentials.map((savedCredential) => ({
        id: savedCredential.id,
        label: savedCredential.label || `${config.label} key`,
        model: normalizeLlmModel(id, savedCredential.model || config.defaultModel),
        maskedApiKey: maskApiKey(decryptApiKey(savedCredential.encryptedApiKey)),
      })),
    };
  }));
}

export async function saveLlmCredential(request, response) {
  try {
    const provider = getLlmProvider(request.params.provider).id;
    const { apiKey, model, label } = request.body || {};
    if (typeof apiKey !== "string" || apiKey.trim().length < 8) {
      return response.status(400).json({ error: "A valid API key is required." });
    }

    const credential = request.user.llmCredentials.create({ provider });
    credential.label = typeof label === "string" && label.trim() ? label.trim() : `${getLlmProvider(provider).label} key`;
    credential.encryptedApiKey = encryptApiKey(apiKey.trim());
    credential.model = normalizeLlmModel(
      provider,
      typeof model === "string" && model.trim() ? model.trim() : getLlmProvider(provider).defaultModel,
    );
    credential.updatedAt = new Date();
    request.user.llmCredentials.push(credential);
    await request.user.save();
    return response.status(201).json({
      credentialId: credential.id,
      label: credential.label,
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
    const credentialId = request.params.credentialId;
    request.user.llmCredentials = credentialId
      ? request.user.llmCredentials.filter((credential) => !(credential.provider === provider && credential.id === credentialId))
      : request.user.llmCredentials.filter((credential) => credential.provider !== provider);
    await request.user.save();
    return response.status(204).end();
  } catch (error) {
    return response.status(400).json({ error: error.message });
  }
}

function addLineNumbers(text) {
  return text.split("\n").map((line, index) => `[L${index + 1}] ${line}`).join("\n");
}

function hasBalancedBraces(text) {
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== "{" && text[index] !== "}") continue;
    let backslashes = 0;
    for (let previous = index - 1; previous >= 0 && text[previous] === "\\"; previous -= 1) backslashes += 1;
    if (backslashes % 2 === 1) continue;
    depth += text[index] === "{" ? 1 : -1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

function findBestMatchIndex(fullText, targetSubstring, hintLineNumber = 1) {
  const matches = [];
  let index = fullText.indexOf(targetSubstring);
  while (index !== -1) {
    matches.push({
      index,
      line: fullText.slice(0, index).split("\n").length,
    });
    index = fullText.indexOf(targetSubstring, index + 1);
  }
  matches.sort((left, right) => Math.abs(left.line - hintLineNumber) - Math.abs(right.line - hintLineNumber));
  return matches[0]?.index ?? -1;
}

function cleanLineTag(value) {
  return typeof value === "string" ? value.replace(/^\[L\d+\]\s*/, "") : "";
}

function validateAndLocatePatches(rawResumeText, suggestions, isLatex) {
  if (!Array.isArray(suggestions)) throw new Error("The LLM response did not contain a valid suggestions array.");

  return suggestions.flatMap((item, index) => {
    const originalSubstring = cleanLineTag(item?.originalSubstring);
    const replacementSubstring = cleanLineTag(item?.replacementSubstring);
    if (!originalSubstring || !replacementSubstring || originalSubstring === replacementSubstring) return [];

    const startChar = findBestMatchIndex(rawResumeText, originalSubstring, Number(item.lineNumber) || 1);
    if (startChar === -1) return [];
    if (isLatex && !hasBalancedBraces(replacementSubstring)) return [];

    const endChar = startChar + originalSubstring.length;
    return [{
      id: item.id || `patch_${index + 1}`,
      section: item.section || "General",
      targetContext: item.targetContext || "",
      lineRange: {
        startLine: rawResumeText.slice(0, startChar).split("\n").length,
        endLine: rawResumeText.slice(0, endChar).split("\n").length,
      },
      charRange: { startChar, endChar },
      originalSubstring,
      replacementSubstring,
      keywordsAdded: Array.isArray(item.keywordsAdded) ? item.keywordsAdded : [],
      reasoning: item.reasoning || "",
    }];
  });
}

function parseJsonContent(content) {
  try {
    return JSON.parse(content);
  } catch {
    throw new Error("The LLM provider returned an invalid JSON diff response.");
  }
}

export async function callLlm(request, response) {
  try {
    const {
      provider: requestedProvider,
      model,
      credentialId,
      jobId,
      applyingId,
      resumeContent,
      fileType = "tex",
      manualJobDescription,
      messages,
    } = request.body || {};

    const provider = getLlmProvider(requestedProvider).id;
    const credential = findCredentials(request.user, provider).find((item) => !credentialId || item.id === credentialId);
    if (!credential) return response.status(422).json({ error: `Configure your ${provider} API key first.` });
    const client = new GenericLlmClient(
      provider,
      decryptApiKey(credential.encryptedApiKey),
      normalizeLlmModel(provider, model || credential.model),
    );
    if (resumeContent === undefined) {
      if (!Array.isArray(messages)) return response.status(400).json({ error: "Resume content or LLM messages are required." });
      return response.json(await client.complete(messages));
    }
    if (typeof resumeContent !== "string" || !resumeContent.trim()) {
      return response.status(400).json({ error: "Resume content (.tex or .txt) is required." });
    }
    if (!["tex", "txt"].includes(String(fileType).toLowerCase())) {
      return response.status(400).json({ error: "fileType must be either tex or txt." });
    }

    const selectedJobId = jobId || applyingId;
    let jobDescription = typeof manualJobDescription === "string" ? manualJobDescription.trim() : "";
    if (selectedJobId) {
      let job;
      try {
        job = await Job.findById(selectedJobId);
      } catch (error) {
        if (error.name === "CastError") return response.status(400).json({ error: "The selected job ID is invalid." });
        throw error;
      }
      const storedDescription = typeof job?.description === "string" ? job.description.trim() : "";
      if (!jobDescription) jobDescription = storedDescription;
      if (job && manualJobDescription?.trim() && !storedDescription) {
        job.description = manualJobDescription.trim();
        await job.save();
      }
    }
    if (!jobDescription) {
      return response.status(200).json({
        success: false,
        requiresManualJD: true,
        message: MANUAL_JOB_DESCRIPTION_MESSAGE,
      });
    }

    const normalizedFileType = String(fileType).toLowerCase();
    const userPrompt = `JOB DESCRIPTION:
"""
${jobDescription}
"""

USER RESUME (${normalizedFileType.toUpperCase()} FORMAT WITH LINE TAGS):
"""
${addLineNumbers(resumeContent)}
"""

Identify missing keywords from the Job Description and return surgical JSON diff suggestions without changing the resume structure.`;
    const result = await client.complete([
      { role: "system", content: RESUME_DIFF_SYSTEM_PROMPT },
      { role: "user", content: userPrompt },
    ], { jsonMode: true });
    const parsed = parseJsonContent(result.content);
    const patches = validateAndLocatePatches(
      resumeContent,
      parsed.suggestions,
      normalizedFileType === "tex" || resumeContent.includes("\\documentclass"),
    );
    return response.json({
      success: true,
      requiresManualJD: false,
      missingKeywordsFound: Array.isArray(parsed.missingKeywordsFound) ? parsed.missingKeywordsFound : [],
      totalPatches: patches.length,
      patches,
    });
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
