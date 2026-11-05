# Gemini integration

Junior.Core calls the Gemini REST API directly (no SDK, so the core stays dependency-free). Default model:
`gemini-3.8-flash` (changeable in Settings). Gemini 1.5 models were shut down in 2025 — don't use them.

## What the app sends

```http
POST https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent
x-goog-api-key: $GEMINI_API_KEY
Content-Type: application/json

{
  "systemInstruction": { "parts": [{ "text": "You are a senior software architect and teacher…" }] },
  "contents": [{ "role": "user", "parts": [{ "text": "<repo metadata, file tree, key files>" }] }],
  "generationConfig": {
    "temperature": 0.4,
    "responseMimeType": "application/json",
    "responseSchema": { "type": "OBJECT", "properties": { … }, "required": [ … ] }
  }
}
```

The JSON in `candidates[0].content.parts[0].text` is deserialized straight into `RepositoryAnalysis`
(Module A) or `PullRequestReview` (Module B). 429/503 are retried with backoff.

## Same calls with `@google/genai` (TypeScript)

Useful if you want to prototype prompts in Node.

```ts
import { GoogleGenAI, Type } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Module A — analyzeRepository
export async function analyzeRepository(repoContext: string) {
  const res = await ai.models.generateContent({
    model: "gemini-3.8-flash",
    contents: repoContext,
    config: {
      systemInstruction: "Reverse-engineer this repository into a pedagogical storyboard…",
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          milestones: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                tasks: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      description: { type: Type.STRING },
                      architecturalReasoning: { type: Type.STRING },
                      filesToCreate: { type: Type.ARRAY, items: { type: Type.STRING } },
                      expectedConcepts: { type: Type.ARRAY, items: { type: Type.STRING } },
                      testCriteria: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ["title", "description", "architecturalReasoning", "filesToCreate", "expectedConcepts", "testCriteria"],
                  },
                },
              },
              required: ["title", "tasks"],
            },
          },
        },
        required: ["summary", "milestones"],
      },
    },
  });
  return JSON.parse(res.text!);
}

// Module B — reviewPullRequest
export async function reviewPullRequest(userCode: string, taskContext: string, repoContext: string) {
  const res = await ai.models.generateContent({
    model: "gemini-3.8-flash",
    contents: `TASK:\n${taskContext}\n\nORIGINAL REPO:\n${repoContext}\n\nSTUDENT CODE:\n${userCode}`,
    config: {
      systemInstruction: "You are a strict but kind Tech Lead. Review the PR and simulate the CI tests.",
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          status: { type: Type.STRING, enum: ["APPROVED", "CHANGES_REQUESTED"] },
          feedback: { type: Type.STRING },
          ciCdResults: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: { testName: { type: Type.STRING }, passed: { type: Type.BOOLEAN }, output: { type: Type.STRING } },
              required: ["testName", "passed", "output"],
            },
          },
        },
        required: ["status", "feedback", "ciCdResults"],
      },
    },
  });
  return JSON.parse(res.text!);
}
```

The full prompts and schemas used by the app are in `desktop/Junior.Core/StoryboardEngine.cs` and
`CodeReviewer.cs`.
