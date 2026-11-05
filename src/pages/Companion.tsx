import { BookOpen, Check, Eye, GitPullRequest, Laptop, Layers, Loader2, Send, Sparkles, Terminal as TermIcon, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { statusIcon } from "../components/workspace/Storyboard";
import { Badge, Button, Markdown, Progress, SectionLabel } from "../components/ui";
import { api, errorText } from "../lib/api";
import { useConnection } from "../lib/bridge";
import { useEvent, useLive } from "../lib/hooks";
import type { CompanionSyncState, TerminalLine } from "../lib/types";

type Tab = "storyboard" | "review" | "terminal";

/** Mobile Companion (375px): storyboard, remote code review and a live terminal feed, synced over Wi-Fi. */
export function Companion() {
  const sync = useLive<CompanionSyncState>("sync", api.syncState);
  const conn = useConnection();
  const [tab, setTab] = useState<Tab>("storyboard");
  const [lines, setLines] = useState<TerminalLine[]>([]);
  const [diff, setDiff] = useState(false);
  const [q, setQ] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const logEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (sync) setLines(sync.terminalTail);
  }, [sync?.projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEvent<TerminalLine>("terminal", (l) => setLines((x) => [...x.slice(-199), l]));
  useEffect(() => logEnd.current?.scrollIntoView({ block: "end" }), [lines, tab]);

  const online = conn === "open" || conn === "desktop";
  const review = sync?.lastReview ?? null;
  const task = sync?.activeTask ?? null;

  const approve = async () => {
    if (!sync?.projectId || !review) return;
    setBusy(true);
    try {
      await api.setTaskStatus(sync.projectId, review.taskId, "done");
    } finally {
      setBusy(false);
    }
  };

  const ask = async () => {
    if (!sync?.projectId || !q.trim()) return;
    setAsking(true);
    setAnswer(null);
    try {
      setAnswer(await api.askMentor(sync.projectId, q, task?.id));
    } catch (e) {
      setAnswer(`**Error:** ${errorText(e)}`);
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-canvas">
      <div className="px-4 pt-[max(12px,env(safe-area-inset-top))]">
        <div className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 ${online ? "border-green/35 bg-green/10" : "border-amber/35 bg-amber/10"}`}>
          <span className={`size-2.5 rounded-full ${online ? "bg-green" : "animate-pulse bg-amber"}`} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold">{online ? `Connected to ${sync?.hostName ?? "your PC"}` : "Reconnecting to your PC…"}</div>
            <div className="truncate font-mono text-[11px] text-muted">{location.host} · Wi-Fi</div>
          </div>
          {online && <Badge tone="green">LIVE</Badge>}
        </div>
      </div>

      {!sync ? (
        <div className="flex flex-1 items-center justify-center text-fg2">
          <Loader2 className="animate-spin" />
        </div>
      ) : !sync.projectId ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-sm text-fg2">
          <Laptop size={28} className="text-muted" />
          Open a project on your PC — it shows up here automatically.
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2 px-4 py-4">
            <div className="text-xl font-bold tracking-[-0.3px]">{sync.projectName?.split("/")[1]}</div>
            <div className="flex items-center gap-2 text-xs text-fg2">
              <span className="flex-1 truncate">{sync.activeMilestone?.title}</span>
              <span className="font-mono text-violet-soft">
                {sync.doneTasks}/{sync.totalTasks}
              </span>
            </div>
            <Progress value={sync.totalTasks ? sync.doneTasks / sync.totalTasks : 0} />
          </div>

          <div className="flex-1 overflow-y-auto px-4 pb-4">
            {tab === "storyboard" && (
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1 rounded-2xl border border-line bg-panel p-3">
                  <div className="flex items-center gap-2 px-1 pb-1">
                    <Layers size={15} className="text-violet-soft" />
                    <span className="flex-1 text-sm font-semibold">Storyboard</span>
                    <Badge tone="violet">synced</Badge>
                  </div>
                  {sync.activeMilestone?.tasks.map((t) => (
                    <div key={t.id} className={`flex items-start gap-2.5 rounded-lg px-2.5 py-2 ${t.id === task?.id ? "border border-violet/40 bg-violet/10" : ""}`}>
                      <span className="mt-0.5">{statusIcon(t)}</span>
                      <div className="min-w-0">
                        <div className={`text-[13px] font-medium ${t.status === "done" ? "text-fg2" : ""}`}>{t.title}</div>
                        <div className="font-mono text-[10.5px] text-muted">{t.id === task?.id ? "now on desktop" : `~${t.estimatedMinutes} min`}</div>
                      </div>
                    </div>
                  ))}
                </div>
                {task && (
                  <div className="flex flex-col gap-2 rounded-2xl border border-amber/30 bg-amber/8 p-4">
                    <div className="flex items-center gap-2">
                      <BookOpen size={14} className="text-amber" />
                      <span className="flex-1 text-[13px] font-semibold text-amber">Why the original does this</span>
                    </div>
                    <div className="text-[13px] leading-relaxed text-fg2">
                      <Markdown text={task.architecturalReasoning} />
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {task.expectedConcepts.map((c) => (
                        <Badge key={c} tone="amber">
                          {c}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === "review" && (
              <div className="flex flex-col gap-3">
                {!review ? (
                  <p className="py-10 text-center text-sm text-fg2">No Pull Request yet. Submit one from the PC.</p>
                ) : (
                  <div className={`flex flex-col gap-3 rounded-2xl border bg-panel p-4 ${review.status === "APPROVED" ? "border-green/35" : "border-red/35"}`}>
                    <div className="flex items-center gap-2">
                      <GitPullRequest size={15} className="text-green" />
                      <span className="flex-1 text-sm font-semibold">PR #{review.number} · Code review</span>
                      <Badge tone={review.status === "APPROVED" ? "green" : "amber"}>{review.status === "APPROVED" ? "Approved" : "Changes requested"}</Badge>
                    </div>
                    <div className="text-[13px] font-medium">{review.title}</div>
                    <div className="flex items-center gap-2">
                      <div className="rounded-full bg-violet p-1.5">
                        <Sparkles size={12} className="text-fg" />
                      </div>
                      <span className="text-xs font-semibold">Tech Lead · AI</span>
                    </div>
                    <div className="text-[13px] leading-relaxed text-fg2">
                      <Markdown text={review.feedback} />
                    </div>
                    {diff &&
                      review.comments.map((c, i) => (
                        <div key={i} className="flex flex-col gap-1.5 rounded-lg border border-line bg-canvas p-2.5">
                          <span className="font-mono text-[11px] text-muted">
                            {c.file}
                            {c.line ? `:${c.line}` : ""}
                          </span>
                          <div className="text-xs leading-relaxed text-fg2">{c.message}</div>
                          {c.suggestion && <pre className="overflow-x-auto rounded border-l-2 border-green bg-green/8 p-2 font-mono text-[11px]">{c.suggestion}</pre>}
                        </div>
                      ))}
                    <div className="flex flex-col gap-1">
                      {review.ciCdResults.map((t, i) => (
                        <div key={i} className="flex items-center gap-2 py-1 text-[13px]">
                          {t.passed ? <Check size={14} className="text-green" /> : <X size={14} className="text-red" />}
                          <span className="flex-1">{t.testName}</span>
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <Button variant="success" size="sm" icon={Check} loading={busy} onClick={approve} disabled={review.status !== "APPROVED"} title="Merge: mark the task as done">
                        Approve PR
                      </Button>
                      <Button size="sm" icon={Eye} onClick={() => setDiff((d) => !d)}>
                        {diff ? "Hide Diff" : "View Diff"}
                      </Button>
                      <Button size="sm" icon={Sparkles} onClick={() => setQ(`Why did the review say: "${review.feedback.slice(0, 120)}"?`)}>
                        Ask AI
                      </Button>
                    </div>
                  </div>
                )}
                <div className="flex flex-col gap-2 rounded-2xl border border-line bg-panel p-3">
                  <SectionLabel>Ask AI Mentor</SectionLabel>
                  {(answer || asking) && (
                    <div className="rounded-lg bg-canvas p-3 text-[13px] leading-relaxed text-fg2">{asking ? <Loader2 size={14} className="animate-spin" /> : <Markdown text={answer ?? ""} />}</div>
                  )}
                  <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void ask();
                    }}
                  >
                    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about this task…" className="h-10 flex-1 rounded-lg border border-line bg-canvas px-3 text-sm outline-none" />
                    <Button variant="primary" icon={Send} loading={asking} disabled={!q.trim()} type="submit" aria-label="Ask" />
                  </form>
                </div>
              </div>
            )}

            {tab === "terminal" && (
              <div className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-3">
                <div className="flex items-center gap-2">
                  <TermIcon size={15} className="text-fg2" />
                  <span className="flex-1 text-sm font-semibold">Terminal</span>
                  {sync.commandRunning ? (
                    <span className="flex items-center gap-1.5 text-[10px] font-bold tracking-wider text-red">
                      <span className="size-1.5 animate-pulse rounded-full bg-red" /> LIVE
                    </span>
                  ) : (
                    <Badge>idle</Badge>
                  )}
                </div>
                {review && (
                  <div className="flex flex-wrap gap-1.5">
                    {review.ciCdResults.slice(0, 4).map((t, i) => (
                      <Badge key={i} tone={t.passed ? "green" : "red"}>
                        {t.testName} {t.passed ? "✓" : "✕"}
                      </Badge>
                    ))}
                  </div>
                )}
                <div className="max-h-[52vh] overflow-y-auto rounded-lg border border-line bg-canvas p-2.5 font-mono text-[11px] leading-[17px] select-text">
                  {lines.length === 0 && <span className="text-muted">No output yet.</span>}
                  {lines.map((l, i) => (
                    <div key={i} className="flex gap-2">
                      <span className="shrink-0 text-faint">{new Date(l.at).toLocaleTimeString([], { hour12: false })}</span>
                      <span className={`break-all ${l.stream === "stderr" ? "text-red/90" : l.stream === "system" ? "text-fg2" : "text-fg"}`}>{l.text}</span>
                    </div>
                  ))}
                  <div ref={logEnd} />
                </div>
              </div>
            )}
          </div>
        </>
      )}

      <nav className="flex border-t border-line bg-panel px-3 pt-2.5 pb-[max(14px,env(safe-area-inset-bottom))]">
        {(
          [
            ["storyboard", Layers, "Storyboard"],
            ["review", GitPullRequest, "Review"],
            ["terminal", TermIcon, "Terminal"],
          ] as const
        ).map(([id, Icon, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`relative flex flex-1 flex-col items-center gap-1 text-[10px] font-medium ${tab === id ? "text-violet-soft" : "text-muted"}`}>
            <Icon size={20} />
            {label}
            {id === "review" && review?.status === "CHANGES_REQUESTED" && <span className="absolute top-0 left-[calc(50%+8px)] size-1.5 rounded-full bg-red" />}
          </button>
        ))}
      </nav>
    </div>
  );
}
