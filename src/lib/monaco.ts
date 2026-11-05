// Monaco runs fully offline (bundled by Vite) — the default loader would fetch it from a CDN.
import * as monaco from "monaco-editor";
import { loader } from "@monaco-editor/react";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/language/json/json.worker?worker";
import CssWorker from "monaco-editor/language/css/css.worker?worker";
import HtmlWorker from "monaco-editor/language/html/html.worker?worker";
import TsWorker from "monaco-editor/language/typescript/ts.worker?worker";

self.MonacoEnvironment = {
  getWorker(_: unknown, label: string) {
    if (label === "json") return new JsonWorker();
    if (label === "css" || label === "scss" || label === "less") return new CssWorker();
    if (label === "html" || label === "handlebars" || label === "razor") return new HtmlWorker();
    if (label === "typescript" || label === "javascript") return new TsWorker();
    return new EditorWorker();
  },
};

monaco.editor.defineTheme("junior", {
  base: "vs-dark",
  inherit: true,
  rules: [
    { token: "comment", foreground: "646B76", fontStyle: "italic" },
    { token: "keyword", foreground: "A5B4FC" },
    { token: "string", foreground: "6EE7B7" },
    { token: "number", foreground: "FDBA74" },
    { token: "type", foreground: "FCD34D" },
    { token: "type.identifier", foreground: "FCD34D" },
  ],
  colors: {
    "editor.background": "#0B0C0E",
    "editor.foreground": "#C9CED6",
    "editorLineNumber.foreground": "#3E434C",
    "editorLineNumber.activeForeground": "#9BA1AB",
    "editor.lineHighlightBackground": "#141619",
    "editor.selectionBackground": "#6366F155",
    "editorCursor.foreground": "#818CF8",
    "editorIndentGuide.background1": "#1B1E23",
    "editorWidget.background": "#141619",
    "editorWidget.border": "#24282F",
    "scrollbarSlider.background": "#E6E8EB18",
  },
});

loader.config({ monaco });

const LANGS: Record<string, string> = {
  ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  json: "json", css: "css", scss: "scss", less: "less", html: "html", md: "markdown", cs: "csharp", csproj: "xml", xml: "xml",
  py: "python", go: "go", rs: "rust", java: "java", kt: "kotlin", rb: "ruby", php: "php", sql: "sql", yml: "yaml", yaml: "yaml",
  sh: "shell", ps1: "powershell", dockerfile: "dockerfile", prisma: "graphql", toml: "ini", env: "ini", vue: "html", svelte: "html",
};

export function languageOf(path: string): string {
  const name = path.split("/").pop()!.toLowerCase();
  if (name === "dockerfile") return "dockerfile";
  return LANGS[name.split(".").pop() ?? ""] ?? "plaintext";
}
