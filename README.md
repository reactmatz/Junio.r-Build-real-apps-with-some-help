# Juni( ).r — build real apps, with some help

Paste a GitHub repository. Junio.r reverse-engineers its architecture with Gemini, turns it into a
step-by-step **storyboard** of milestones and tasks, and coaches you while you rebuild it: you write the
code, open a simulated **Pull Request**, and an AI Tech Lead reviews it and runs a simulated **CI/CD**
pipeline. A **Mobile Companion** follows along on your phone over Wi-Fi.

Same stack as Minehub: **.NET 10 (WPF + WebView2)** host + **React 19 / Vite / Tailwind 4** UI.

## Run

Requirements: Windows 10/11, Node 22+, .NET 10 SDK.

```bash
npm install
npm run desktop     # Vite on :1430 + the .NET window (hot reload)
npm run publish     # single-file Junior.exe in ./publish
```

On first launch open **Settings**, pick a provider and paste its key:
- **Google Gemini** (free tier) — https://aistudio.google.com/apikey or `GEMINI_API_KEY`
- **Anthropic Claude** (paid API) — https://console.anthropic.com/settings/keys or `ANTHROPIC_API_KEY`

Prompts and repository context are trimmed to stay light on free quotas (~12k input tokens per analysis),
and an overloaded model (503/529) is retried once on a lighter one. A GitHub token (`GITHUB_TOKEN`) is optional — needed only for private repos
or to avoid GitHub's 60 requests/hour anonymous limit.

### Import a storyboard instead of analyzing

Generate the storyboard in any chat (e.g. Claude) and use **Import storyboard file** on the home screen —
no AI quota spent on the analysis. Format and a ready prompt: [docs/storyboard-format.md](docs/storyboard-format.md).

### Learn: text courses with exercises

The **Learn** tab is a course player like freeCodeCamp, without videos: each lesson explains one concept in text
and you practice it in a code editor that checks your answer (HTML, CSS and JavaScript run in a live preview).
Courses are imported as JSON: **Copy AI prompt**, ask any AI for the topic you want, and import the file.
Format: [docs/course-format.md](docs/course-format.md).

### Quiz: flashcards with spaced repetition

The **Quiz** tab studies decks of flip cards and multiple-choice questions. Right answers push a card further
away (1, 3, 7, 14, 30 days); misses come back the same day. Study by topic, review what is due or drill your
weak cards. Decks are JSON too: [docs/quiz-format.md](docs/quiz-format.md).

### Open in browser

The globe icon in the title bar opens the same app in your default browser (one-time login link to
`http://localhost:8080`). Everything runs on the PC; the browser talks to it over a WebSocket.

### Mobile Companion

**Connect Mobile Companion** shows a QR code. Turn on "Allow devices on my Wi-Fi", scan it with the
phone, and it pairs automatically (or type the 6-digit code). The phone gets the storyboard, the
concept card for the current task, the latest review (approve / view diff / ask AI) and a live
terminal feed. Paired devices can be revoked at any time.

## Architecture

```
src/                     React UI (same bundle for the window, the browser and the phone)
  lib/bridge.ts          one protocol, two transports: WebView2 postMessage | WebSocket
  pages/ImportHub.tsx    import a repo, list projects
  pages/Workspace.tsx    storyboard · explorer · Monaco · xterm · PR panel
  pages/Companion.tsx    mobile view
desktop/
  Junior.Core/           no NuGet dependencies
    StoryboardEngine     Module A — analyzeRepository(repoUrl, geminiApiKey) → RepositoryAnalysis
    CodeReviewer         Module B — reviewPullRequest(userCode, task, repoContext) → PullRequestReview
    CompanionServer      Module C — Kestrel + WebSocket, QR / code pairing, LAN toggle
    GeminiClient         Gemini REST with JSON schema output (see docs/gemini.md)
    RepositoryIngestor   GitHub REST: metadata, tree, key files
    ProjectStore         %APPDATA%\Junio.r\projects\{id}\ (analysis, reviews, workspace)
    TerminalService      runs commands in the project workspace
    CommandRouter        every UI command, events (job, project, review, sync, terminal…)
  Junior.Desktop/        WPF window hosting WebView2
```

Protocol — JS → .NET `{ id, cmd, args }`; .NET → JS `{ type: "response", id, ok, result | error }` or
`{ type: "event", event, payload }`.

Data lives in `%APPDATA%\Junio.r`: `config.json` (keys are stored locally only), `projects/`,
`companion-devices.json`.
