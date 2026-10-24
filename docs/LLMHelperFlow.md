# Backend Specification & Documentation: Surgical Resume Diff Engine (`callLLM`)

> **Instructions for the AI Coding Agent:**
> 1. **Scope:** Perform **backend changes only**. Do not modify frontend UI files in this task.
> 2. **Inspect Existing Codebase First:** Locate the existing LLM controller (containing `callLLM`), the User/API-key retrieval logic, and the Job / `applying` Mongoose model before writing code.
> 3. **Preserve Existing Conventions:** Match the existing project's module system (`CommonJS` `require` vs `ES Modules` `import`), error-handling wrapper, and database field names.
> 4. **Update Documentation:** Once the backend changes in `callLLM` are complete, save or update this `README.md` in the backend directory to reflect the exact route path and schema field names used.

---

## 1. Feature Overview & Core Objective

When a user triggers `callLLM` from the Resume page in the frontend, they select a target **Job** (`applying`) they are applying for and send their current resume content (`.tex` LaTeX or `.txt` plain text).

**Strict Requirement — DO NOT Regenerate the Full Resume:**
* Calling an LLM to rewrite an entire `.tex` file wastes tokens and frequently corrupts LaTeX compilation (broken macros, missing `{}` braces, altered layout structure).
* Instead, the LLM must act strictly as a **Surgical ATS Keyword & Phrasing Optimizer**. It analyzes the Job Description against the resume and returns **only targeted diffs** (which specific phrase/sentence to replace or where to inject missing keywords like `Redux`, `TypeScript`, `CI/CD`, etc.).
* Because LLMs tokenize text into sub-words and frequently miscount raw character indices, **the LLM must return exact verbatim Search-and-Replace JSON blocks**, and **the Node.js backend must deterministically calculate the exact `startLine`, `endLine`, `startChar`, and `endChar` offsets** while verifying that LaTeX curly braces `{}` remain balanced.

---

## 2. Step-by-Step Backend Workflow (`callLLM`)

### Step 1: Retrieve User's LLM API Key
* Fetch the user's stored API key from the authenticated user context/database (as already set up in the API key management flow) or from the request payload/headers.
* Return `401 Unauthorized` or `400 Bad Request` if no API key is available.

### Step 2: Resolve the Job Description (Two-Case Flow)
The user selects a job (`jobId` / `applyingId`) when calling `callLLM`. Look up the job's `applying` data to extract the `jobDescription`.

* **Case A — Job Description IS Available:**
  * Either found in the database under the selected job (`applying.jobDescription` / `jobDescription`) OR passed directly in the request body via `manualJobDescription`.
  * *Bonus:* If `manualJobDescription` was provided in the request body because the DB field was previously empty, persist it to the database record so the user never has to paste it twice.
  * Proceed to **Step 3**.

* **Case B — Job Description is NOT Available (Missing or Empty):**
  * Do **NOT** call the LLM.
  * Immediately return a response to the UI instructing the user to paste the job description manually:
    ```json
    {
      "success": false,
      "requiresManualJD": true,
      "message": "Hey, please paste the job description—I'm not able to get it automatically. Just copy and paste the job description over here."
    }
    ```

### Step 3: Line-Number Pre-Processing
Before sending the `.tex` or `.txt` resume to the LLM, prepend 1-based line tags (`[L1] `, `[L2] `, `[L3] `...) to every line. This gives the LLM line-level grounding without mutating the original resume string held in memory.

### Step 4: Call the LLM with the Constant System Prompt
Feed the **Constant System Prompt**, the **Job Description**, and the **Line-Numbered Resume** to the LLM using JSON mode (`response_format: { type: "json_object" }` or `responseMimeType: "application/json"`).

### Step 5: Deterministic Offset Calculation & LaTeX Safety Check in Node.js
For every suggestion returned by the LLM:
1. Strip any accidental `[Lxx]` prefix from `originalSubstring` and `replacementSubstring`.
2. Verify `originalSubstring` exists verbatim inside the raw resume string. (If the substring appears multiple times, pick the occurrence closest to the LLM's reported `lineNumber`).
3. If the file is `.tex`, verify that unescaped curly braces `{` and `}` are balanced in `replacementSubstring` so LaTeX compilation cannot break.
4. Compute exact `startChar`, `endChar`, `startLine`, and `endLine` in Node.js and return the verified patch list to the frontend.

---

## 3. Constant System Prompt

Use this exact system prompt inside `llmController`:

```javascript
const RESUME_DIFF_SYSTEM_PROMPT = `You are a surgical Resume Keyword & ATS Optimization Engine for .tex (LaTeX) and .txt resumes.
Your ONLY job is to suggest targeted, minimal replacements that naturally weave missing keywords and skills from the Job Description into the user's existing resume bullets, project descriptions, or skills section.

STRICT RULES:
1. DO NOT regenerate the entire resume. Return ONLY the specific changes (diffs).
2. DO NOT alter the structure, document layout, preamble, section headers, or spacing of the resume.
3. For .tex files, PRESERVE all LaTeX commands and macros (e.g., \\resumeItem{...}, \\textbf{...}, \\item, \\emph{...}) and ensure every opening brace "{" has a matching closing brace "}". Escape special LaTeX characters (\\%, \\&, \\$, \\#, \\_) if you introduce them inside text.
4. "originalSubstring" MUST be copied character-for-character from the user's resume (WITHOUT the [Lxx] line prefix tag) so the backend can run an exact substring match.
5. Keep edits grounded in the user's existing projects and experience—inject relevant keywords from the Job Description (e.g., adding Redux, TypeScript, REST APIs, Redis, Docker where contextually appropriate) or sharpen phrasing instead of inventing fake work history.
6. Respond ONLY with valid JSON matching this exact schema:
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
```

---

## 4. Reference Implementation for `callLLM`

> **Agent Note:** Adapt the imports (e.g., Mongoose Job/Applying model, User API key extraction, and LLM SDK/fetch call) to match the existing files in the repository.

```javascript
// controllers/llmController.js

/**
 * Prepends [L1], [L2]... to each line of the resume so the LLM can identify line numbers.
 */
function addLineNumbers(text) {
  return text
    .split("\n")
    .map((line, index) => `[L${index + 1}] ${line}`)
    .join("\n");
}

/**
 * Ensures a suggested LaTeX replacement does not break curly brace {} balance.
 */
function hasBalancedBraces(str) {
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === "{" && str[i - 1] !== "\\") depth++;
    if (str[i] === "}" && str[i - 1] !== "\\") depth--;
    if (depth < 0) return false;
  }
  return depth === 0;
}

/**
 * Finds all occurrences of a substring and picks the one closest to the LLM's target lineNumber.
 */
function findBestMatchIndex(fullText, targetSubstring, hintLineNumber = 1) {
  const matches = [];
  let pos = fullText.indexOf(targetSubstring);

  while (pos !== -1) {
    const lineAtPos = fullText.slice(0, pos).split("\n").length;
    matches.push({ index: pos, line: lineAtPos });
    pos = fullText.indexOf(targetSubstring, pos + 1);
  }

  if (matches.length === 0) return -1;
  if (matches.length === 1) return matches[0].index;

  // Tie-breaker: pick occurrence closest to hintLineNumber
  matches.sort(
    (a, b) => Math.abs(a.line - hintLineNumber) - Math.abs(b.line - hintLineNumber)
  );
  return matches[0].index;
}

/**
 * Validates each LLM suggestion and calculates exact line and character coordinates.
 */
function validateAndLocatePatches(rawResumeText, suggestions = [], isLatex = true) {
  const validatedPatches = [];

  for (const item of suggestions) {
    const cleanOriginal = (item.originalSubstring || "").replace(/^\[L\d+\]\s*/, "");
    const cleanReplacement = (item.replacementSubstring || "").replace(/^\[L\d+\]\s*/, "");

    if (!cleanOriginal || !cleanReplacement || cleanOriginal === cleanReplacement) {
      continue;
    }

    const startCharIndex = findBestMatchIndex(
      rawResumeText,
      cleanOriginal,
      Number(item.lineNumber) || 1
    );

    if (startCharIndex === -1) {
      // Skip if the LLM hallucinated text that does not exist verbatim in the resume
      continue;
    }

    const endCharIndex = startCharIndex + cleanOriginal.length;

    // Prevent broken LaTeX compilation by enforcing balanced braces
    if (isLatex && hasBalancedBraces(cleanOriginal) && !hasBalancedBraces(cleanReplacement)) {
      continue;
    }

    const exactStartLine = rawResumeText.slice(0, startCharIndex).split("\n").length;
    const exactEndLine = exactStartLine + cleanOriginal.split("\n").length - 1;

    validatedPatches.push({
      id: item.id || `patch_${validatedPatches.length + 1}`,
      section: item.section || "General",
      targetContext: item.targetContext || "",
      lineRange: {
        startLine: exactStartLine,
        endLine: exactEndLine,
      },
      charRange: {
        startChar: startCharIndex,
        endChar: endCharIndex,
      },
      originalSubstring: cleanOriginal,
      replacementSubstring: cleanReplacement,
      keywordsAdded: Array.isArray(item.keywordsAdded) ? item.keywordsAdded : [],
      reasoning: item.reasoning || "",
    });
  }

  return validatedPatches;
}

/**
 * Main Controller Function: callLLM
 */
const callLLM = async (req, res) => {
  try {
    const {
      jobId,                 // Selected job / applying ID from frontend
      resumeContent,         // Raw .tex or .txt string
      fileType = "tex",      // "tex" or "txt"
      manualJobDescription,  // Provided when user pastes JD manually after Case B prompt
    } = req.body;

    // 1. Validate Resume Input
    if (!resumeContent || typeof resumeContent !== "string") {
      return res.status(400).json({
        success: false,
        message: "Resume content (.tex or .txt) is required.",
      });
    }

    // 2. Retrieve User's API Key (Adapt to your existing API key setup)
    const userApiKey = req.user?.apiKey || req.user?.llmApiKey || req.body.apiKey;
    if (!userApiKey) {
      return res.status(401).json({
        success: false,
        message: "API key not found. Please add your LLM API key first.",
      });
    }

    // 3. Resolve Job Description from Selected Job (applying) or Manual Fallback
    let jobDescription = manualJobDescription?.trim() || "";

    if (jobId) {
      // TODO for Agent: Replace `JobModel` and field path with the repo's actual Applying/Job model
      const jobRecord = await JobModel.findById(jobId);
      if (jobRecord) {
        const storedJD =
          jobRecord.applying?.jobDescription ||
          jobRecord.jobDescription ||
          "";

        if (!jobDescription && storedJD.trim()) {
          jobDescription = storedJD.trim();
        }

        // Cache manually pasted JD into the DB if it was missing before
        if (manualJobDescription?.trim() && !storedJD.trim()) {
          if (jobRecord.applying) {
            jobRecord.applying.jobDescription = manualJobDescription.trim();
          } else {
            jobRecord.jobDescription = manualJobDescription.trim();
          }
          await jobRecord.save();
        }
      }
    }

    // CASE B: Job Description is missing -> Ask UI to prompt user to paste it
    if (!jobDescription) {
      return res.status(200).json({
        success: false,
        requiresManualJD: true,
        message:
          "Hey, please paste the job description—I'm not able to get it automatically. Just copy and paste the job description over here.",
      });
    }

    // CASE A: Job Description is present -> Call LLM with Constant System Prompt
    const numberedResume = addLineNumbers(resumeContent);
    const userPrompt = `
JOB DESCRIPTION:
"""
${jobDescription}
"""

USER RESUME (${fileType.toUpperCase()} FORMAT WITH LINE TAGS):
"""
${numberedResume}
"""

Identify missing keywords from the Job Description and return surgical JSON diff suggestions without changing the resume structure.`;

    // Execute LLM Call (Defaulting to Gemini JSON mode; adapt if repo uses OpenAI/Anthropic SDK)
    const geminiEndpoint = `[https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=$](https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=$){userApiKey}`;
    const llmResponse = await fetch(geminiEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: RESUME_DIFF_SYSTEM_PROMPT }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: "application/json",
        },
      }),
    });

    const llmData = await llmResponse.json();
    if (!llmResponse.ok) {
      throw new Error(llmData.error?.message || "Failed to generate suggestions from LLM.");
    }

    const rawJsonText = llmData.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const parsedResult = JSON.parse(rawJsonText);

    const isLatex =
      fileType.toLowerCase() === "tex" || resumeContent.includes("\\documentclass");

    const patches = validateAndLocatePatches(
      resumeContent,
      parsedResult.suggestions || [],
      isLatex
    );

    return res.status(200).json({
      success: true,
      requiresManualJD: false,
      missingKeywordsFound: parsedResult.missingKeywordsFound || [],
      totalPatches: patches.length,
      patches,
    });
  } catch (error) {
    console.error("Error in callLLM:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Internal server error while processing resume diffs.",
    });
  }
};

module.exports = { callLLM };
```

---

## 5. API Contract Summary

### Endpoint
`POST /api/llm/call` *(or existing route wired to `callLLM`)*

### Request Payload
| Field | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `jobId` | `string` | Yes | ID of the selected job / `applying` entry |
| `resumeContent` | `string` | Yes | Raw `.tex` or `.txt` content of the user's resume |
| `fileType` | `"tex" \| "txt"` | No | Defaults to `"tex"` |
| `manualJobDescription` | `string` | No | Sent when the user manually pastes the JD after receiving `requiresManualJD: true` |

### Response 1: Missing Job Description (`requiresManualJD: true`)
```json
{
  "success": false,
  "requiresManualJD": true,
  "message": "Hey, please paste the job description—I'm not able to get it automatically. Just copy and paste the job description over here."
}
```

### Response 2: Surgical Diffs Generated (`requiresManualJD: false`)
```json
{
  "success": true,
  "requiresManualJD": false,
  "missingKeywordsFound": ["Redux", "TypeScript"],
  "totalPatches": 1,
  "patches": [
    {
      "id": "patch_1",
      "section": "Projects",
      "targetContext": "E-Commerce Web App",
      "lineRange": {
        "startLine": 28,
        "endLine": 28
      },
      "charRange": {
        "startChar": 940,
        "endChar": 1018
      },
      "originalSubstring": "\\resumeItem{Developed a responsive frontend dashboard using React and Tailwind CSS.}",
      "replacementSubstring": "\\resumeItem{Developed a responsive frontend dashboard using React, Redux for state management, and Tailwind CSS.}",
      "keywordsAdded": ["Redux"],
      "reasoning": "Injects Redux state management required by the frontend role into your existing React project bullet."
    }
  ]
}
```