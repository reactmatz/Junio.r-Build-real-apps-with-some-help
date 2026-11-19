import type { ReactNode } from "react";

/**
 * Tiny VS Code–style syntax highlighter for lessons, quiz cards and notes (no dependency).
 * Colors follow the Dark+ theme: keywords purple/blue, functions yellow, properties and variables light blue,
 * types teal, strings orange, numbers green, comments gray-green. See `.tok-*` in index.css.
 */

const KEYWORDS = new Set(
  (
    "abstract as async await base bool break byte case catch char checked class const continue decimal default delegate do double " +
    "dynamic else enum event explicit export extends extern false final finally fixed float for foreach from function get global goto " +
    "if implements implicit import in init instanceof int interface internal is let lock long namespace new null nullptr object of operator " +
    "out override package params partial private protected public readonly record ref required return sbyte sealed select set short " +
    "sizeof static string struct super switch this throw true try type typeof uint ulong unchecked undefined unsafe ushort using value " +
    "var virtual void volatile when where while with yield satisfies keyof declare module def elif except lambda pass raise None True False " +
    "and or not fn impl mut pub use match loop crate self Self func go defer chan map range end then local nil echo fi done esac"
  ).split(" "),
);
const CONTROL = new Set("if else for foreach while do switch case break continue return throw try catch finally await yield goto when match loop".split(" "));

const HASH_COMMENT = new Set(["py", "python", "bash", "sh", "shell", "zsh", "yaml", "yml", "toml", "ruby", "rb", "ps1", "powershell", "dockerfile", "r"]);
const MARKUP = new Set(["html", "xml", "svg", "vue", "xaml", "csproj"]);
const STYLE = new Set(["css", "scss", "sass", "less"]);

type Tok = [cls: string | null, text: string];

function generic(code: string, lang: string): Tok[] {
  const hash = HASH_COMMENT.has(lang) ? "|#.*" : "";
  const re = new RegExp(
    String.raw`(\/\/.*|\/\*[\s\S]*?\*\/${hash})` + // 1 comment
      String.raw`|(\$?@?"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|` + "`(?:\\\\.|[^`\\\\])*`)" + // 2 string
      String.raw`|(\b\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?[mMfFdDnLuU]?\b|\b0x[\da-fA-F]+\b)` + // 3 number
      String.raw`|([A-Za-z_$][\w$]*)`, // 4 identifier
    "g",
  );
  const out: Tok[] = [];
  let last = 0;
  for (const m of code.matchAll(re)) {
    const at = m.index!;
    if (at > last) out.push([null, code.slice(last, at)]);
    const [text, com, str, num, id] = m;
    if (com) out.push(["com", text]);
    else if (str) out.push(["str", text]);
    else if (num) out.push(["num", text]);
    else if (id) {
      const before = code.slice(0, at).trimEnd();
      const after = code.slice(at + text.length);
      const member = before.endsWith(".") || before.endsWith("?."); // promise.catch(), obj.default
      const call = /^\s*(<[\w\s,<>[\]?]*>)?\s*\(/.test(after) && (member || !KEYWORDS.has(text));
      if (KEYWORDS.has(text) && !member) out.push([CONTROL.has(text) ? "ctl" : "kw", text]);
      else if (call) out.push(["fn", text]);
      else if (member) out.push(["prop", text]);
      else if (/^[A-Z][a-z0-9]/.test(text) || /^[A-Z][A-Z0-9]*[a-z]/.test(text)) out.push(["type", text]);
      else out.push(["var", text]);
    }
    last = at + text.length;
  }
  if (last < code.length) out.push([null, code.slice(last)]);
  return out;
}

function markup(code: string): Tok[] {
  const re = /(<!--[\s\S]*?-->)|(<\/?)([\w:.-]+)|([\w:@.-]+)(?=\s*=)|("[^"]*"|'[^']*')|(\/?>)/g;
  const out: Tok[] = [];
  let last = 0;
  let inTag = false;
  for (const m of code.matchAll(re)) {
    const at = m.index!;
    const [text, com, open, tag, attr, str, close] = m;
    if (!inTag && (attr || str)) continue; // text content: leave as is
    if (at > last) out.push([null, code.slice(last, at)]);
    if (com) out.push(["com", text]);
    else if (open) {
      out.push(["punc", open], ["tag", tag]);
      inTag = true;
    } else if (attr) out.push(["attr", text]);
    else if (str) out.push(["str", text]);
    else if (close) {
      out.push(["punc", close]);
      inTag = false;
    }
    last = at + text.length;
  }
  if (last < code.length) out.push([null, code.slice(last)]);
  return out;
}

function style(code: string): Tok[] {
  const re = /(\/\*[\s\S]*?\*\/)|("[^"]*"|'[^']*')|(@[\w-]+)|(--[\w-]+|[a-z-]+)(?=\s*:(?!:))|(#[\da-fA-F]{3,8}\b|-?\b\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|s|ms|fr|deg|ch)?\b)|([^{};]+)(?=\{)|(\b[\w-]+)(?=\()/g;
  const out: Tok[] = [];
  let last = 0;
  for (const m of code.matchAll(re)) {
    const at = m.index!;
    if (at > last) out.push([null, code.slice(last, at)]);
    const [text, com, str, at_, prop, num, sel, fn] = m;
    out.push([com ? "com" : str ? "str" : at_ ? "kw" : prop ? "prop" : num ? "num" : sel ? "sel" : fn ? "fn" : null, text]);
    last = at + text.length;
  }
  if (last < code.length) out.push([null, code.slice(last)]);
  return out;
}

const PLAIN = new Set(["text", "txt", "plain", "plaintext", "output", "console", "md", "markdown"]);

export function highlight(code: string, lang = ""): ReactNode[] {
  const l = lang.toLowerCase();
  if (PLAIN.has(l)) return [code];
  const toks = MARKUP.has(l) || (!l && /^\s*</.test(code)) ? markup(code) : STYLE.has(l) ? style(code) : generic(code, l);
  return toks.map(([cls, text], i) => (cls ? <span key={i} className={`tok-${cls}`}>{text}</span> : text));
}

// ------------------------------------------------------------------ paste: HTML → Markdown

/**
 * Converts what an AI chat puts on the clipboard (HTML of the rendered answer) back to the small Markdown the app
 * renders: code blocks keep their language, inline code keeps its backticks, bold, headings, lists and tables survive.
 */
export function htmlToMarkdown(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, style, button, svg, mat-icon").forEach((n) => n.remove());
  let pendingLang = "";

  const langOf = (pre: Element) => {
    const code = pre.querySelector("code") ?? pre;
    const m = /(?:language|lang)-([\w#+-]+)/.exec(`${code.className} ${pre.className}`) ?? /^([\w#+-]+)$/.exec(pre.getAttribute("data-language") ?? "");
    const lang = m?.[1] ?? pendingLang;
    pendingLang = "";
    return LANG_NAMES[lang.toLowerCase()] ?? lang.toLowerCase();
  };

  const inlineOf = (n: Node): string => {
    if (n.nodeType === Node.TEXT_NODE) return (n.textContent ?? "").replace(/\s+/g, " ");
    if (!(n instanceof Element)) return "";
    const tag = n.tagName.toLowerCase();
    const kids = () => [...n.childNodes].map(inlineOf).join("");
    if (tag === "br") return "\n";
    if (tag === "code") return "`" + (n.textContent ?? "").replace(/`/g, "'") + "`";
    if (tag === "strong" || tag === "b") {
      const t = kids().trim();
      return t ? `**${t}**` : "";
    }
    return kids();
  };

  const blocks: string[] = [];
  const walk = (n: Node, listDepth = 0) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = (n.textContent ?? "").replace(/\s+/g, " ").trim();
      if (t) blocks.push(t);
      return;
    }
    if (!(n instanceof Element)) return;
    const tag = n.tagName.toLowerCase();
    const cls = typeof n.className === "string" ? n.className : "";

    // A code block header ("JavaScript", "Copy code"): remember the language, drop the text.
    if (!n.querySelector("pre") && tag !== "pre" && /decoration|header|toolbar|code-block-title|lang/i.test(cls)) {
      const t = (n.textContent ?? "").trim();
      if (t && t.length < 24) pendingLang = t.split(/\s/)[0];
      return;
    }
    if (tag === "pre") {
      blocks.push("```" + langOf(n) + "\n" + (n.textContent ?? "").replace(/\n+$/, "") + "\n```");
      return;
    }
    if (/^h[1-6]$/.test(tag)) {
      blocks.push("### " + inlineOf(n).trim());
      return;
    }
    if (tag === "p") {
      const t = inlineOf(n).trim();
      if (t) blocks.push(t);
      return;
    }
    if (tag === "ul" || tag === "ol") {
      const items = [...n.children].filter((c) => c.tagName.toLowerCase() === "li");
      blocks.push(
        items
          .map((li, i) => {
            const nested = [...li.children].filter((c) => /^(ul|ol)$/i.test(c.tagName));
            nested.forEach((c) => c.remove());
            const head = `${"  ".repeat(listDepth)}${tag === "ol" ? `${i + 1}.` : "-"} ${inlineOf(li).trim()}`;
            return [head, ...nested.map((c) => htmlToMarkdown(c.outerHTML).replace(/^/gm, "  "))].join("\n");
          })
          .join("\n"),
      );
      return;
    }
    if (tag === "table") {
      const rows = [...n.querySelectorAll("tr")].map((tr) => [...tr.children].map((c) => inlineOf(c).trim().replace(/\|/g, "\\|")));
      if (rows.length) {
        const w = Math.max(...rows.map((r) => r.length));
        const line = (r: string[]) => "| " + Array.from({ length: w }, (_, i) => r[i] ?? "").join(" | ") + " |";
        blocks.push([line(rows[0]), "| " + Array(w).fill("---").join(" | ") + " |", ...rows.slice(1).map(line)].join("\n"));
      }
      return;
    }
    const inlineOnly = [...n.childNodes].every((c) => c.nodeType === Node.TEXT_NODE || (c instanceof Element && /^(code|strong|b|em|i|span|a|br|u|s|sup|sub|mark|kbd)$/i.test(c.tagName) && !c.querySelector("pre, p, div, ul, ol, table")));
    if (inlineOnly && tag !== "body") {
      const t = inlineOf(n).trim();
      if (t) blocks.push(t);
      return;
    }
    n.childNodes.forEach((c) => walk(c, listDepth));
  };
  walk(doc.body);
  return blocks
    .join("\n\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const LANG_NAMES: Record<string, string> = {
  javascript: "js",
  typescript: "ts",
  "c#": "csharp",
  csharp: "csharp",
  python: "python",
  html: "html",
  css: "css",
  bash: "bash",
  shell: "bash",
  json: "json",
  sql: "sql",
  jsx: "jsx",
  tsx: "tsx",
};

/** Plain text pasted from somewhere without HTML: wraps lines that clearly look like code in a fenced block. */
export function fencePlainCode(text: string): string {
  if (text.includes("```")) return text;
  const looksCode = (l: string) =>
    /^\s*(const|let|var|function|import|export|class|public|private|return|if \(|for \(|await|using|namespace|def |<\w+[\s>]|[\w.$]+\s*\(.*\)\s*;?\s*$|[}\])];?$|\.\w+\(|\w+\s*=\s*.+;\s*$)/.test(l) ||
    /[;{}]\s*$/.test(l);
  const lines = text.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; ) {
    if (looksCode(lines[i])) {
      let j = i;
      while (j < lines.length && (looksCode(lines[j]) || (lines[j].trim() === "" && j + 1 < lines.length && looksCode(lines[j + 1])) || /^\s{2,}\S/.test(lines[j]))) j++;
      if (j - i >= 2) {
        out.push("```", ...lines.slice(i, j), "```");
        i = j;
        continue;
      }
    }
    out.push(lines[i++]);
  }
  return out.join("\n");
}
