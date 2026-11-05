import { AlertTriangle, Check, GitPullRequest, Info, Loader2, RotateCw, X, Zap } from "lucide-react";
import type { PullRequestReview } from "../../lib/types";
import { Badge, Button, Markdown, SectionLabel } from "../ui";

/** Right slide-over: simulated Pull Request with the AI Tech Lead review and CI/CD results (Module B). */
export function PrPanel({
  reviews,
  selected,
  onSelect,
  branch,
  reviewing,
  onRerun,
  onClose,
  onOpenFile,
}: {
  reviews: PullRequestReview[];
  selected: PullRequestReview | null;
  onSelect: (r: PullRequestReview) => void;
  branch: string;
  reviewing: boolean;
  onRerun: () => void;
  onClose: () => void;
  onOpenFile: (path: string, line?: number | null) => void;
}) {
  const r = selected;
  const passed = r?.ciCdResults.filter((t) => t.passed).length ?? 0;
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-col gap-2.5 border-b border-line p-4">
        <div className="flex items-center gap-2">
          <GitPullRequest size={15} className={r?.status === "APPROVED" ? "text-green" : "text-violet-soft"} />
          <span className="font-mono text-xs text-muted">{r ? `Pull Request #${r.number}` : "Pull Request"}</span>
          {reviewing ? (
            <Badge tone="amber">
              <Loader2 size={10} className="animate-spin" /> Reviewing
            </Badge>
          ) : r ? (
            <Badge tone={r.status === "APPROVED" ? "green" : "amber"}>{r.status === "APPROVED" ? "Approved" : "Changes requested"}</Badge>
          ) : null}
          <div className="flex-1" />
          <button onClick={onClose} aria-label="Close" className="text-muted hover:text-fg">
            <X size={15} />
          </button>
        </div>
        {r && <div className="text-[15px] leading-snug font-semibold">{r.title}</div>}
        <div className="flex items-center gap-2">
          <span className="rounded-md border border-line bg-elevated px-2 py-1 font-mono text-[11px] text-fg2">{branch} → main</span>
        </div>
        {reviews.length > 1 && (
          <select
            value={r?.id}
            onChange={(e) => onSelect(reviews.find((x) => x.id === e.target.value)!)}
            className="h-8 rounded-md border border-line bg-canvas px-2 text-xs outline-none"
          >
            {reviews.map((x) => (
              <option key={x.id} value={x.id}>
                #{x.number} · {x.title} · {x.status === "APPROVED" ? "approved" : "changes requested"}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
        {reviewing && !r && (
          <div className="flex flex-col items-center gap-3 py-10 text-center text-sm text-fg2">
            <Loader2 className="animate-spin text-violet-soft" />
            The AI Tech Lead is reading your code and running the checks…
          </div>
        )}
        {!reviewing && !r && (
          <div className="py-10 text-center text-sm leading-relaxed text-fg2">
            No Pull Requests yet. Write the files for the current task, then click <b className="text-fg">Submit PR for Review</b>.
          </div>
        )}
        {r && (
          <>
            <div className={`flex flex-col gap-3 rounded-xl border bg-elevated p-4 ${r.status === "APPROVED" ? "border-green/35" : "border-red/35"}`}>
              <div className="flex items-center gap-2">
                <div className="rounded-full bg-violet p-1.5">
                  <Zap size={12} className="text-fg" />
                </div>
                <div className="flex-1">
                  <div className="text-xs font-semibold">Tech Lead · AI</div>
                  <div className="text-[10px] text-muted">{new Date(r.createdAt).toLocaleString()}</div>
                </div>
                {r.comments.filter((c) => c.severity === "error").length > 0 && <Badge tone="red">{r.comments.filter((c) => c.severity === "error").length} issue(s)</Badge>}
              </div>
              <div className="text-[13px] leading-relaxed text-fg2 select-text">
                <Markdown text={r.feedback} />
              </div>
            </div>

            {r.comments.map((c, i) => (
              <div key={i} className="flex flex-col gap-2 rounded-xl border border-line bg-canvas p-3">
                <button className="flex items-center gap-2 text-left" onClick={() => onOpenFile(c.file, c.line)}>
                  {c.severity === "error" ? <AlertTriangle size={13} className="text-red" /> : c.severity === "warning" ? <AlertTriangle size={13} className="text-amber" /> : <Info size={13} className="text-violet-soft" />}
                  <span className="truncate font-mono text-[11px] text-fg2 hover:text-fg hover:underline">
                    {c.file}
                    {c.line ? `:${c.line}` : ""}
                  </span>
                </button>
                <div className="text-[12.5px] leading-relaxed text-fg2 select-text">
                  <Markdown text={c.message} />
                </div>
                {c.suggestion && (
                  <pre className="overflow-x-auto rounded-md border-l-2 border-green bg-green/8 p-2 font-mono text-[11.5px] leading-relaxed text-fg select-text">
                    {c.suggestion}
                  </pre>
                )}
              </div>
            ))}

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <Zap size={12} className="text-fg2" />
                <SectionLabel>CI/CD · simulated pipeline</SectionLabel>
                <div className="flex-1" />
                <span className="font-mono text-[11px] text-muted">
                  {passed}/{r.ciCdResults.length} passed
                </span>
              </div>
              {r.ciCdResults.map((t, i) => (
                <details key={i} className="group rounded-lg px-3 py-2 open:bg-canvas hover:bg-elevated">
                  <summary className="flex cursor-pointer list-none items-center gap-2.5 text-[13px]">
                    {t.passed ? <Check size={14} className="text-green" /> : <X size={14} className="text-red" />}
                    <span className="flex-1">{t.testName}</span>
                    <span className={`font-mono text-[11px] ${t.passed ? "text-muted" : "text-red"}`}>{t.passed ? "passed" : "failed"}</span>
                  </summary>
                  <pre className="mt-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-fg2 select-text">{t.output}</pre>
                </details>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="flex gap-2 border-t border-line p-4">
        <Button className="flex-1" icon={RotateCw} loading={reviewing} onClick={onRerun}>
          {r ? "Re-run review" : "Submit for review"}
        </Button>
      </div>
    </div>
  );
}
