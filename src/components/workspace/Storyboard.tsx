import { Check, ChevronDown, ChevronRight, Circle, CircleDot, FilePlus, Layers, Loader2, Play, Send, Sparkles } from "lucide-react";
import { useState } from "react";
import { api, errorText } from "../../lib/api";
import type { RepositoryAnalysis, Task } from "../../lib/types";
import { Badge, Button, Markdown, Progress, SectionLabel } from "../ui";

export function statusIcon(t: Task, size = 15) {
  if (t.status === "done") return <Check size={size} className="shrink-0 text-green" />;
  if (t.status === "inReview") return <Loader2 size={size} className="shrink-0 animate-spin text-amber" />;
  if (t.status === "active") return <CircleDot size={size} className="shrink-0 text-violet-soft" />;
  return <Circle size={size} className="shrink-0 text-muted" />;
}

/** Left panel: milestones + tasks, the selected task's what/how/why, and the AI mentor. */
export function Storyboard({
  project,
  selected,
  onSelect,
  onProject,
  onOpenFile,
  onRun,
  existing,
}: {
  project: RepositoryAnalysis;
  selected: Task;
  onSelect: (t: Task) => void;
  onProject: (p: RepositoryAnalysis) => void;
  onOpenFile: (path: string, create: boolean) => void;
  onRun: (cmd: string) => void;
  existing: Set<string>;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(project.milestones.map((m) => [m.id, m.tasks.some((t) => t.id === selected.id)])),
  );
  const [q, setQ] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const all = project.milestones.flatMap((m) => m.tasks);
  const done = all.filter((t) => t.status === "done").length;

  const ask = async (question: string) => {
    if (!question.trim()) return;
    setAsking(true);
    setAnswer(null);
    try {
      setAnswer(await api.askMentor(project.id, question, selected.id));
    } catch (e) {
      setAnswer(`**Couldn't ask the mentor:** ${errorText(e)}`);
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-col gap-2 border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex-1 text-[13px] font-semibold">Storyboard</span>
          <span className="font-mono text-xs text-violet-soft">
            {done}/{all.length}
          </span>
        </div>
        <Progress value={all.length ? done / all.length : 0} />
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="flex flex-col gap-1 p-2">
          {project.milestones.map((m, mi) => {
            const mDone = m.tasks.filter((t) => t.status === "done").length;
            const isOpen = open[m.id];
            return (
              <div key={m.id}>
                <button
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-elevated"
                  onClick={() => setOpen((o) => ({ ...o, [m.id]: !o[m.id] }))}
                >
                  {isOpen ? <ChevronDown size={14} className="text-muted" /> : <ChevronRight size={14} className="text-muted" />}
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-semibold tracking-[1px] text-muted">MILESTONE {mi + 1}</div>
                    <div className="truncate text-[13px] font-semibold">{m.title}</div>
                  </div>
                  <span className="font-mono text-[11px] text-muted">
                    {mDone}/{m.tasks.length}
                  </span>
                </button>
                {isOpen &&
                  m.tasks.map((t, ti) => (
                    <button
                      key={t.id}
                      onClick={() => onSelect(t)}
                      className={`ml-2 flex w-[calc(100%-8px)] items-start gap-2.5 rounded-lg border px-3 py-2 text-left transition ${
                        t.id === selected.id ? "border-violet/45 bg-violet/10" : "border-transparent hover:bg-elevated"
                      }`}
                    >
                      <span className="mt-0.5">{statusIcon(t)}</span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-[13px] leading-snug font-medium ${t.status === "done" ? "text-fg2" : ""}`}>{t.title}</span>
                        <span className="block font-mono text-[10.5px] text-muted">
                          step {String(mi + 1).padStart(2, "0")}.{ti + 1} · ~{t.estimatedMinutes} min
                        </span>
                      </span>
                    </button>
                  ))}
              </div>
            );
          })}
        </div>

        <div className="m-3 flex flex-col gap-3 rounded-xl border border-line bg-elevated p-4">
          <div className="flex items-center gap-2">
            <SectionLabel>{selected.status === "done" ? "Completed task" : "Current task"}</SectionLabel>
            <div className="flex-1" />
            {selected.status === "todo" && (
              <button
                className="text-[11px] text-violet-soft hover:underline"
                onClick={() => api.setTaskStatus(project.id, selected.id, "active").then(onProject)}
              >
                Start this task
              </button>
            )}
          </div>
          <div className="text-[15px] font-semibold">{selected.title}</div>
          <div className="text-[12.5px] leading-relaxed text-fg2">
            <Markdown text={selected.description} />
          </div>

          {selected.filesToCreate.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <SectionLabel>Files</SectionLabel>
              {selected.filesToCreate.map((f) => (
                <button
                  key={f}
                  onClick={() => onOpenFile(f, !existing.has(f))}
                  className="flex items-center gap-2 rounded-md px-1.5 py-1 text-left font-mono text-[11.5px] text-fg2 hover:bg-line"
                >
                  {existing.has(f) ? <Check size={12} className="text-green" /> : <FilePlus size={12} className="text-violet-soft" />}
                  <span className="truncate">{f}</span>
                </button>
              ))}
            </div>
          )}

          {selected.setupCommands.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <SectionLabel>How</SectionLabel>
              {selected.setupCommands.map((c) => (
                <button
                  key={c}
                  onClick={() => onRun(c)}
                  className="flex items-center gap-2 rounded-md bg-canvas px-2 py-1.5 text-left font-mono text-[11.5px] text-fg2 hover:text-fg"
                  title="Run in terminal"
                >
                  <Play size={11} className="text-green" />
                  <span className="truncate">{c}</span>
                </button>
              ))}
            </div>
          )}

          <div className="flex gap-2.5 rounded-lg border border-amber/30 bg-amber/8 p-3">
            <Layers size={15} className="mt-0.5 shrink-0 text-amber" />
            <div className="flex flex-col gap-1">
              <div className="text-xs font-semibold text-amber">Why the original does this</div>
              <div className="text-xs leading-relaxed text-fg2">
                <Markdown text={selected.architecturalReasoning} />
              </div>
            </div>
          </div>

          {selected.expectedConcepts.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selected.expectedConcepts.map((c) => (
                <Badge key={c} tone="violet">
                  {c}
                </Badge>
              ))}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <SectionLabel>Acceptance criteria</SectionLabel>
            {selected.testCriteria.map((c) => (
              <div key={c} className="flex gap-2 text-xs leading-relaxed text-fg2">
                <span className="text-muted">•</span>
                {c}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-line p-3">
        <div className="flex items-center gap-2">
          <Sparkles size={14} className="text-violet-soft" />
          <span className="flex-1 text-[13px] font-semibold">Ask AI Mentor</span>
          <Badge>context: this task</Badge>
        </div>
        {(answer || asking) && (
          <div className="max-h-44 overflow-y-auto rounded-lg border border-line bg-canvas p-3 text-xs leading-relaxed text-fg2 select-text">
            {asking ? <Loader2 size={14} className="animate-spin text-violet-soft" /> : <Markdown text={answer ?? ""} />}
          </div>
        )}
        <form
          className="flex items-center gap-2 rounded-lg border border-line bg-canvas py-1.5 pr-1.5 pl-3"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(q);
          }}
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Why does the original do this?"
            className="flex-1 bg-transparent text-xs outline-none placeholder:text-muted"
          />
          <Button variant="primary" size="sm" icon={Send} loading={asking} disabled={!q.trim()} type="submit" aria-label="Ask" className="!h-7 !px-2" />
        </form>
        <div className="flex flex-wrap gap-1.5">
          {["Explain this concept simply", "What should I build first?"].map((s) => (
            <button key={s} onClick={() => ask(s)} className="rounded-full border border-line px-2.5 py-1 text-[11px] text-fg2 hover:text-fg">
              {s}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
