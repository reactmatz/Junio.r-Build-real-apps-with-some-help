// Learn: course types, the AI prompt for generating courses, and the exercise checker.
import fullstack from "../courses/fullstack.json";
import csharp from "../courses/csharp-essencial.json";

export interface ExerciseCheck {
  type: "includes" | "notIncludes" | "regex" | "js";
  message: string;
  value?: string;
  pattern?: string;
  flags?: string;
  code?: string;
}
export interface Exercise {
  language: string;
  instructions?: string;
  starter?: string;
  solution?: string;
  hint?: string;
  html?: string;
  preview?: string;
  checks: ExerciseCheck[];
}
export interface Lesson {
  id: string;
  title: string;
  content: string;
  exercise?: Exercise | null;
}
export interface CourseModule {
  id: string;
  title: string;
  summary?: string;
  lessons: Lesson[];
}
export interface Course {
  id: string;
  title: string;
  description: string;
  level?: string;
  tags: string[];
  modules: CourseModule[];
  importedAt?: string;
}
export interface CourseSummary {
  id: string;
  title: string;
  description: string;
  level: string;
  tags: string[];
  modules: number;
  lessons: number;
  importedAt: string;
  builtIn?: boolean;
}
export interface LessonProgress {
  done: boolean;
  code?: string | null;
  updatedAt: string;
}
export interface CourseProgress {
  lessons: Record<string, LessonProgress>;
  lastLessonId?: string | null;
}

/** Courses that ship inside the app (their progress is stored like any other). */
export const BUILT_IN: Course[] = [fullstack as Course, csharp as Course];

export const summarize = (c: Course, builtIn = false): CourseSummary => ({
  id: c.id,
  title: c.title,
  description: c.description,
  level: c.level ?? "",
  tags: c.tags,
  modules: c.modules.length,
  lessons: c.modules.reduce((n, m) => n + m.lessons.length, 0),
  importedAt: c.importedAt ?? "",
  builtIn,
});

/** Languages whose code runs in the browser sandbox (preview, console and "js" checks). */
export const RUNNABLE = new Set(["html", "css", "javascript"]);

/** Monaco language id for an exercise language. */
export const monacoLang = (l: string) => ({ jsx: "javascript", tsx: "typescript", csharp: "csharp", "c#": "csharp" })[l] ?? l;

// ------------------------------------------------------------------ static checks (on the code text)

export interface CheckResult {
  message: string;
  passed: boolean;
}

function staticCheck(c: ExerciseCheck, code: string): boolean {
  if (c.type === "includes") return code.includes(c.value ?? "");
  if (c.type === "notIncludes") return !code.includes(c.value ?? "");
  if (c.type === "regex") {
    try {
      return new RegExp(c.pattern ?? "", c.flags ?? "").test(code);
    } catch {
      return false;
    }
  }
  return false;
}

// ------------------------------------------------------------------ sandbox (html / css / javascript)

export interface RunOutput {
  logs: { level: string; text: string }[];
  results: boolean[]; // one per "js" check, in order
  timedOut: boolean;
}

const escScript = (s: string) => s.replace(/<\/script/gi, "<\\/script");

let tailwind: Promise<string> | null = null;
const loadTailwind = () => (tailwind ??= import("@tailwindcss/browser?raw").then((m) => m.default as string));

/**
 * Builds the srcdoc for the preview iframe. The page logs console output to the parent, runs the user's code,
 * then each "js" check as an async function of `logs` (globals declared by the user are in scope, `await` works).
 */
export async function buildDoc(ex: Exercise, code: string, tests: string[], token: string): Promise<string> {
  const lang = ex.language;
  const tw = ex.preview === "tailwind" ? `<script>${escScript(await loadTailwind())}</script>` : "";
  const html = lang === "html" ? code : (ex.html ?? "");
  const css = lang === "css" ? `<style>${code.replace(/<\/style/gi, "")}</style>` : "";
  const js = lang === "javascript" ? `<script>${escScript(code)}</script>` : "";
  const harness = `<script>
(() => {
  const T = ${JSON.stringify(token)};
  const send = (m) => parent.postMessage(Object.assign({ __junior: T }, m), "*");
  const fmt = (v) => { try { return typeof v === "string" ? v : typeof v === "function" ? v.toString() : JSON.stringify(v, null, 0) ?? String(v); } catch { return String(v); } };
  window.__logs = [];
  for (const level of ["log", "info", "warn", "error"]) {
    const orig = console[level].bind(console);
    console[level] = (...a) => { const text = a.map(fmt).join(" "); window.__logs.push(text); send({ type: "log", level, text }); orig(...a); };
  }
  window.addEventListener("error", (e) => send({ type: "log", level: "error", text: e.message }));
  window.__tests = ${escScript(JSON.stringify(tests))};
})();
</script>`;
  const runTests = `<script>
window.addEventListener("load", async () => {
  const results = [];
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  for (const t of window.__tests) {
    try { results.push(!!(await new AsyncFunction("logs", t)(window.__logs.slice()))); }
    catch { results.push(false); }
  }
  parent.postMessage({ __junior: ${JSON.stringify(token)}, type: "results", results }, "*");
});
</script>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>html{color-scheme:dark}body{font-family:system-ui,sans-serif;margin:12px;color:#e6e8eb;background:#141619}</style>${harness}${tw}${css}</head><body>${html}${js}${runTests}</body></html>`;
}

// ------------------------------------------------------------------ grading

export interface Grade {
  results: CheckResult[];
  passed: boolean;
}

/** Static checks are graded here; "js" checks come from the sandbox run (`sandbox` = their booleans in order). */
export function grade(ex: Exercise, code: string, sandbox: boolean[] | null): Grade {
  let j = 0;
  const results = ex.checks.map((c) => ({
    message: c.message,
    passed: c.type === "js" ? (sandbox?.[j++] ?? false) : staticCheck(c, code),
  }));
  return { results, passed: results.length > 0 && results.every((r) => r.passed) };
}

// ------------------------------------------------------------------ AI prompt (also in docs/course-format.md)

export const COURSE_PROMPT = `Create a complete, up-to-date course as ONE JSON file for the Junio.r learning app.
Topic: <WRITE THE LANGUAGE OR TECHNOLOGY HERE, e.g. "Python from zero to APIs with FastAPI">

Teach with text only (no videos). Each lesson explains one concept with short examples in Markdown, then gives a small exercise the learner types in a code editor to practice that exact syntax. Follow current best practices of the industry. Order lessons from beginner to advanced and cover the language syntax plus the main related tools.

Output ONLY valid JSON (no comments, no text around it) in this exact shape:
{
  "id": "kebab-case-id",
  "title": "Course title",
  "description": "One or two sentences.",
  "level": "Beginner to intermediate",
  "tags": ["tag1", "tag2"],
  "modules": [
    {
      "id": "kebab-case-id",
      "title": "Module title",
      "summary": "What the module covers.",
      "lessons": [
        {
          "id": "kebab-case-id",
          "title": "Lesson title",
          "content": "Markdown: explanation with \`inline code\`, **bold**, lists, ### headings and fenced code blocks.",
          "exercise": {
            "language": "html | css | javascript | jsx | typescript | csharp | python | sql | ...",
            "instructions": "Exactly what to type, step by step.",
            "starter": "Code the editor starts with.",
            "solution": "A correct answer that passes every check.",
            "hint": "A nudge without giving the answer.",
            "html": "CSS lessons only: the HTML the CSS is applied to.",
            "checks": [
              { "type": "includes", "value": "text that must appear", "message": "What the learner must do" },
              { "type": "notIncludes", "value": "text that must not appear", "message": "..." },
              { "type": "regex", "pattern": "JavaScript regex source", "flags": "i", "message": "..." },
              { "type": "js", "code": "return <boolean expression>;", "message": "..." }
            ]
          }
        }
      ]
    }
  ]
}

Rules for checks:
- Every exercise has 2 to 5 checks and its "solution" passes all of them.
- Prefer "regex" with flexible whitespace (\\\\s*) so different correct styles pass.
- "js" checks only work for html, css and javascript exercises. They run in a browser page after the learner's code: the HTML is in "document", top-level variables and functions of the learner's script are in scope, and "logs" is an array of everything printed with console.log. Example: "return typeof sum === 'function' && sum(2, 3) === 5;"
- For every other language use "includes" and "regex".
Aim for 8 to 12 modules with 4 to 8 lessons each.`;
