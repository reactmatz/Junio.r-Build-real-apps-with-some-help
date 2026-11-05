# Storyboard file format

Generate the storyboard anywhere (for example in a Claude chat), save it as a `.json` file and use
**Import storyboard file** on the home screen. No AI quota is spent on the analysis; the in-app AI is only
used for Pull Request reviews and the mentor.

A ```` ```json ```` fenced block is accepted too (paste the whole chat answer into a file). Comments and
trailing commas are tolerated. `id`s and statuses are assigned on import.

```json
{
  "name": "Minehub",
  "repoUrl": "https://github.com/owner/repo",
  "summary": "2–3 sentences: what the project does and how it is built.",
  "stack": ["React 19", ".NET 10", "WebView2"],
  "architecture": [
    { "name": "UI", "technology": "React + Vite", "responsibility": "Screens and state" }
  ],
  "milestones": [
    {
      "title": "Project setup",
      "goal": "What works at the end of this milestone",
      "tasks": [
        {
          "title": "Scaffold the Vite + React app",
          "description": "What to build, step by step (≤60 words).",
          "architecturalReasoning": "Why the original does it this way and the trade-off.",
          "filesToCreate": ["package.json", "src/main.tsx"],
          "expectedConcepts": ["Bundlers", "Entry points"],
          "testCriteria": ["npm run build succeeds", "src/main.tsx renders <App />"],
          "setupCommands": ["npm create vite@latest . -- --template react-ts"],
          "estimatedMinutes": 20
        }
      ]
    }
  ],
  "fileTree": "optional: the original tree, used as context in PR reviews"
}
```

Required: `milestones[].tasks[].title`. Everything else is optional but makes reviews much better —
`testCriteria` become the simulated CI tests.

## Prompt to use in a chat

> Analyze the repository `<URL or attached code>` and write a rebuild course for a junior developer who will
> recreate it from an empty folder, as JSON in the Junio.r storyboard format below. 3–8 milestones in the
> order a team would ship (setup → data → domain → API → UI → CI), 2–6 tasks each, in dependency order,
> 10–40 minutes per task. Use the real stack and file paths. `architecturalReasoning` explains why the
> authors made each decision and the trade-off. `testCriteria` are 2–4 concrete checks verifiable by
> reading the code. Answer with the JSON only.
>
> (paste the JSON example above)
