import { Loader2, type LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { highlight } from "../lib/highlight";

type Variant = "primary" | "secondary" | "ghost" | "success" | "danger";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-violet text-fg hover:brightness-110",
  secondary: "border border-line bg-elevated text-fg hover:bg-line",
  ghost: "text-fg2 hover:bg-elevated hover:text-fg",
  success: "bg-green text-fg hover:brightness-110",
  danger: "border border-red/40 bg-red/10 text-red hover:bg-red/15",
};

export function Button({
  variant = "secondary",
  size = "md",
  icon: Icon,
  loading,
  children,
  className = "",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "lg"; icon?: LucideIcon; loading?: boolean }) {
  const sz = size === "sm" ? "h-8 px-3 text-[12.5px] gap-1.5" : size === "lg" ? "h-11 px-5 text-sm gap-2" : "h-9 px-3.5 text-[13px] gap-2";
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={`inline-flex shrink-0 items-center justify-center rounded-lg font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${sz} ${VARIANTS[variant]} ${className}`}
    >
      {loading ? <Loader2 size={15} className="animate-spin" /> : Icon ? <Icon size={15} /> : null}
      {children}
    </button>
  );
}

export type Tone = "violet" | "green" | "amber" | "red" | "neutral";
const TONES: Record<Tone, string> = {
  violet: "bg-violet/14 text-violet-soft",
  green: "bg-green/14 text-green",
  amber: "bg-amber/14 text-amber",
  red: "bg-red/14 text-red",
  neutral: "bg-fg2/12 text-fg2",
};

export function Badge({ tone = "neutral", children, className = "" }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${TONES[tone]} ${className}`}>{children}</span>;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-line bg-panel ${className}`}>{children}</div>;
}

export function Progress({ value, className = "", tone = "bg-violet" }: { value: number | null; className?: string; tone?: string }) {
  return (
    <div className={`h-1.5 overflow-hidden rounded-full bg-elevated ${className}`}>
      {value === null ? (
        <div className={`h-full w-1/3 animate-[slide_1.2s_ease-in-out_infinite] rounded-full ${tone}`} />
      ) : (
        <div className={`h-full rounded-full transition-[width] duration-500 ${tone}`} style={{ width: `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%` }} />
      )}
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="text-[10px] font-semibold tracking-[1.1px] text-muted uppercase">{children}</div>;
}

export function Modal({ children, onClose, width = "max-w-[460px]", label }: { children: ReactNode; onClose: () => void; width?: string; label: string }) {
  return (
    <div
      className="fixed inset-0 z-50 flex animate-[fade_.15s_ease-out] items-center justify-center bg-canvas/75 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div role="dialog" aria-modal="true" aria-label={label} className={`w-full ${width} animate-[pop_.18s_ease-out] rounded-2xl border border-line bg-panel shadow-2xl shadow-canvas`}>
        {children}
      </div>
    </div>
  );
}

/** Tiny Markdown renderer: headings, paragraphs, lists, tables, **bold**, `code` and fenced code. No HTML is injected. */
export function Markdown({ text }: { text: string }) {
  // split → [text, lang, code, text, lang, code, …]
  const parts = ("\n" + text.replace(/\r\n/g, "\n") + "\n").split(/\n[ \t]*```[ \t]*([\w#+.-]*)[^\n]*\n([\s\S]*?)\n[ \t]*```[ \t]*(?=\n)/);
  const out: ReactNode[] = [];
  for (let i = 0; i < parts.length; i += 3) {
    out.push(...mdBlocks(parts[i], i));
    if (i + 2 < parts.length)
      out.push(
        <pre key={`c${i}`} data-lang={parts[i + 1] || undefined}>
          <code>{highlight(parts[i + 2], parts[i + 1])}</code>
        </pre>,
      );
  }
  return <div className="md">{out}</div>;
}

const isRow = (l: string) => /^\s*\|.*\|\s*$/.test(l);
const isList = (l: string) => /^\s*([-*]|\d+\.)\s/.test(l);
const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));

function mdBlocks(src: string, i: number): ReactNode[] {
  const lines = src.split("\n");
  const out: ReactNode[] = [];
  let k = 0;
  while (k < lines.length) {
    const line = lines[k];
    const key = `${i}-${k}`;
    if (!line.trim()) { k++; continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(line.trim());
    if (h) {
      out.push(h[1].length <= 2 ? <h3 key={key}>{inline(h[2])}</h3> : <h4 key={key}>{inline(h[2])}</h4>);
      k++;
      continue;
    }
    if (isRow(line) && k + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[k + 1])) {
      const head = cells(line);
      const rows: string[][] = [];
      k += 2;
      while (k < lines.length && isRow(lines[k])) rows.push(cells(lines[k++]));
      out.push(
        <div key={key} className="md-table">
          <table>
            <thead>
              <tr>{head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>{head.map((_, j) => <td key={j}>{inline(r[j] ?? "")}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (isList(line)) {
      const items: string[] = [];
      while (k < lines.length && isList(lines[k])) items.push(lines[k++].replace(/^\s*([-*]|\d+\.)\s/, ""));
      out.push(
        <ul key={key}>
          {items.map((t, j) => <li key={j}>{inline(t)}</li>)}
        </ul>,
      );
      continue;
    }
    const para: string[] = [];
    while (k < lines.length && lines[k].trim() && !isRow(lines[k]) && !isList(lines[k]) && !/^#{1,4}\s/.test(lines[k].trim())) para.push(lines[k++]);
    if (!para.length) para.push(lines[k++]);
    out.push(<p key={key}>{inline(para.join("\n"))}</p>);
  }
  return out;
}

function inline(s: string): ReactNode[] {
  return s.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("`") && part.endsWith("`") ? (
      <code key={i}>{highlight(part.slice(1, -1))}</code>
    ) : part.startsWith("**") && part.endsWith("**") ? (
      <strong key={i}>{part.slice(2, -2)}</strong>
    ) : (
      part
    ),
  );
}
