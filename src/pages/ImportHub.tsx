import { ArrowRight, Check, Circle, FolderGit2, FileUp, GitBranch, Hourglass, KeyRound, Loader2, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "../lib/api";
import { isDesktop } from "../lib/bridge";
import { useEvent } from "../lib/hooks";
import type { JobProgress, ProjectSummary, RepositoryAnalysis, Settings } from "../lib/types";
import { Badge, Button, Card, Progress, SectionLabel } from "../components/ui";

// The analysis runs as a chain of small AI requests (outline, then one per milestone), with pauses in between.
const PHASES = ["Metadata", "File tree", "Key files", "Outline", "Milestones", "Finalizing"];
function phaseOf(step: string): number | null {
  if (step.startsWith("Reading repository")) return 0;
  if (step.startsWith("Extracting")) return 1;
  if (step.startsWith("Reading key")) return 2;
  if (step.startsWith("Outline")) return 3;
  if (step.startsWith("Milestone")) return 4;
  if (step.startsWith("Finalizing")) return 5;
  return null; // waits ("Model busy — retrying in 25s") keep the current phase
}
const isWait = (s: string) => /busy|retrying|Pausing|switching|Rate limit/i.test(s);

/** Screen 1 — Project Import & Repository Analysis Hub. */
export function ImportHub({
  settings,
  onOpen,
  onSettings,
  onWorkspace,
}: {
  settings: Settings | null;
  onOpen: (id: string) => void;
  onSettings: () => void;
  onWorkspace: () => void;
}) {
  const [url, setUrl] = useState("");
  const [running, setRunning] = useState(false);
  const [step, setStep] = useState(-1); // phase index
  const [label, setLabel] = useState("Starting");
  const [frac, setFrac] = useState(0);
  const [mile, setMile] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<RepositoryAnalysis | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    api.listProjects().then(setProjects, () => {});
  }, [result]);
  useEvent<JobProgress>(
    "job",
    (j) => {
      if (!running || !j.title.startsWith("Analyzing") || j.state !== "running") return;
      setLabel(j.step);
      if (j.total > 0) setFrac(j.done / j.total);
      const i = phaseOf(j.step);
      if (i !== null) setStep(i);
      const m = /^Milestone (\d+\/\d+)/.exec(j.step);
      if (m) setMile(m[1]);
    },
    [running],
  );

  const analyze = async () => {
    setErr(null);
    setResult(null);
    setRunning(true);
    setStep(0);
    setLabel("Starting");
    setFrac(0);
    setMile("");
    try {
      setResult(await api.analyzeRepository(url.trim()));
      setStep(PHASES.length);
      setFrac(1);
    } catch (e) {
      const msg = errorText(e);
      // Cancelling is not an error; finished steps are cached, so analyzing again resumes.
      setErr(/^Cancelled/.test(msg) ? null : msg);
      setStep(-1);
    } finally {
      setRunning(false);
      setCancelling(false);
    }
  };

  const cancel = () => {
    setCancelling(true);
    void api.cancelJob().catch(() => setCancelling(false));
  };

  const fileInput = useRef<HTMLInputElement>(null);
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    setErr(null);
    try {
      setResult(await api.importStoryboard(await file.text()));
      setStep(-1);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const claude = settings?.provider === "claude";
  const noKey = settings !== null && !(claude ? settings.hasAnthropicKey : settings.hasGeminiKey);
  const pct = Math.round(frac * 100);
  const waiting = running && isWait(label);
  const tasks = result?.milestones.flatMap((m) => m.tasks) ?? [];
  const hours = Math.max(1, Math.round(tasks.reduce((s, t) => s + t.estimatedMinutes, 0) / 60));

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[1100px] flex-col items-center gap-10 px-4 py-10 md:px-12 md:py-14">
        {/* hero */}
        <div className="flex w-full max-w-[800px] flex-col items-center gap-4 text-center">
          <Badge tone="violet">✦ AI-powered reverse engineering</Badge>
          <h1 className="text-[30px] leading-[1.15] font-bold tracking-[-0.8px] md:text-[44px]">
            Import any repo.
            <br />
            Rebuild it like a senior.
          </h1>
          <p className="max-w-[640px] text-[15px] leading-relaxed text-fg2 md:text-base">
            Paste a GitHub repository. Junio.r maps its architecture, turns it into a step-by-step storyboard, and runs you through Pull Requests and CI/CD like
            a real team.
          </p>
          <div className="mt-2 w-full overflow-hidden rounded-xl border border-line bg-panel shadow-[0_12px_40px_-12px] shadow-violet/20">
            <form
              className="flex w-full flex-col gap-2 p-2 md:flex-row md:items-center"
              onSubmit={(e) => {
                e.preventDefault();
                if (!running && url.trim()) void analyze();
              }}
            >
              <label className="flex flex-1 items-center gap-2.5 px-3 py-2">
                <GitBranch size={18} className="shrink-0 text-fg2" />
                <input
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://github.com/owner/repository"
                  className="w-full bg-transparent font-mono text-sm outline-none placeholder:text-muted"
                  spellCheck={false}
                  autoFocus
                />
              </label>
              {running ? (
                <Button variant="secondary" icon={X} loading={cancelling} disabled={cancelling} type="button" onClick={cancel}>
                  {cancelling ? "Cancelling…" : "Cancel"}
                </Button>
              ) : (
                <Button variant="primary" icon={Sparkles} disabled={!url.trim() || noKey} type="submit">
                  Analyze repository
                </Button>
              )}
            </form>
            {(running || (result && result.model !== "imported")) && (
              <div className="flex flex-col gap-3 border-t border-line px-4 pt-3 pb-4 text-left">
                <div className="flex items-center gap-2 text-[13px]">
                  {result ? (
                    <Check size={15} className="text-green" />
                  ) : waiting ? (
                    <Hourglass size={15} className="text-amber" />
                  ) : (
                    <Loader2 size={15} className="animate-spin text-violet-soft" />
                  )}
                  <span className={`font-semibold ${waiting ? "text-amber" : ""}`}>{result ? "Analysis complete" : label}</span>
                  <span className="flex-1 truncate font-mono text-[11px] text-muted">· {url.replace(/^https?:\/\/(www\.)?github\.com\//, "")}</span>
                  <span className="font-mono text-xs font-bold text-violet-soft">{pct}%</span>
                </div>
                <Progress value={frac} />
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-6">
                  {PHASES.map((s, i) => {
                    const state = i < step ? "done" : i === step ? "running" : "pending";
                    return (
                      <div
                        key={s}
                        className={`flex items-center gap-1.5 text-[11.5px] leading-tight ${state === "pending" ? "text-muted" : state === "running" ? "text-fg" : "text-fg2"}`}
                      >
                        {state === "done" ? (
                          <Check size={13} className="shrink-0 text-green" />
                        ) : state === "running" ? (
                          <Loader2 size={13} className="shrink-0 animate-spin text-violet-soft" />
                        ) : (
                          <Circle size={13} className="shrink-0" />
                        )}
                        <span>
                          {s}
                          {i === 4 && mile ? ` ${mile}` : ""}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          {noKey ? (
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs">
              <button onClick={onSettings} className="flex items-center gap-1.5 text-amber hover:underline">
                <KeyRound size={13} /> Add your {claude ? "Anthropic" : "Gemini"} API key to analyze{!isDesktop && " (on the PC)"}
              </button>
              <button type="button" onClick={onWorkspace} className="text-violet-soft hover:underline">
                or open the editor without AI →
              </button>
            </div>
          ) : (
            <p className="text-xs text-muted">
              Public & private repos · Read-only GitHub access · ~2–4 min analysis ·{" "}
              <button type="button" onClick={onWorkspace} className="text-violet-soft hover:underline">
                or skip and open the editor →
              </button>
            </p>
          )}
          <input ref={fileInput} type="file" accept=".json,.txt,.md,application/json" className="hidden" onChange={(e) => void importFile(e.target.files?.[0])} />
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={running}
            className="flex items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs text-fg2 transition hover:border-violet/40 hover:text-fg disabled:opacity-50"
            title="Import a storyboard JSON generated elsewhere (e.g. in a Claude chat). No AI quota used."
          >
            <FileUp size={13} /> Import storyboard file (.json) — no AI quota used
          </button>
          {err && <p className="text-sm text-red">{err}</p>}
        </div>

        {/* overview */}
        {result && (
          <div className="w-full max-w-[800px]">
            <Card className="flex flex-col gap-4 p-5">
              <div className="flex items-start gap-3">
                <div className="flex-1">
                  <div className="text-lg font-bold">{result.name}</div>
                  <div className="font-mono text-[11px] text-muted">
                    {result.owner}/{result.name} · {result.defaultBranch}
                  </div>
                </div>
                <Badge tone="green">{result.model === "imported" ? "Imported" : "Analyzed"}</Badge>
              </div>
              <p className="text-[13px] leading-relaxed text-fg2">{result.summary}</p>
              <div className="flex flex-wrap gap-1.5">
                {result.stack.map((s, i) => (
                  <Badge key={s} tone={(["violet", "green", "amber", "neutral"] as const)[i % 4]}>
                    {s}
                  </Badge>
                ))}
              </div>
              <div className="flex flex-col gap-2">
                <SectionLabel>Architecture</SectionLabel>
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-canvas p-3">
                  {result.architecture.slice(0, 5).map((l, i) => (
                    <div key={l.name} className="flex items-center gap-2">
                      {i > 0 && <ArrowRight size={13} className="text-muted" />}
                      <div className="rounded-lg border border-violet/30 bg-violet/8 px-2.5 py-1.5" title={l.responsibility}>
                        <div className="text-[11px] font-semibold">{l.name}</div>
                        <div className="font-mono text-[10px] text-muted">{l.technology}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  [tasks.length, "steps"],
                  [result.milestones.length, "milestones"],
                  [`~${hours}h`, "to rebuild"],
                ].map(([n, l]) => (
                  <div key={l} className="rounded-lg bg-elevated px-3 py-2.5">
                    <div className="font-mono text-base font-bold">{n}</div>
                    <div className="text-[11px] text-muted">{l}</div>
                  </div>
                ))}
              </div>
              <Button variant="primary" size="lg" icon={ArrowRight} onClick={() => onOpen(result.id)}>
                Start Rebuilding This Project
              </Button>
            </Card>
          </div>
        )}

        {/* projects */}
        {projects.length > 0 && (
          <div className="flex w-full flex-col gap-3">
            <SectionLabel>Your projects</SectionLabel>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {projects.map((p) => (
                <Card key={p.id} className="group flex flex-col gap-3 p-4 transition hover:border-violet/40">
                  <button className="flex flex-col gap-3 text-left" onClick={() => onOpen(p.id)}>
                    <div className="flex items-center gap-2">
                      <FolderGit2 size={16} className="text-violet-soft" />
                      <span className="flex-1 truncate font-semibold">{p.name}</span>
                      <span className="font-mono text-[11px] text-muted">
                        {p.doneTasks}/{p.totalTasks}
                      </span>
                    </div>
                    <div className="truncate font-mono text-[11px] text-muted">
                      {p.owner === "local" ? "Free workspace · no storyboard" : `${p.owner}/${p.name}`}
                    </div>
                    <Progress value={p.totalTasks ? p.doneTasks / p.totalTasks : 0} />
                  </button>
                  {isDesktop && (
                    <button
                      className="flex items-center gap-1 self-end text-[11px] text-muted opacity-0 transition group-hover:opacity-100 hover:text-red"
                      onClick={async () => {
                        if (!confirm(`Delete ${p.name} and its workspace?`)) return;
                        await api.deleteProject(p.id);
                        setProjects(await api.listProjects());
                      }}
                    >
                      <Trash2 size={12} /> Delete
                    </button>
                  )}
                </Card>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
