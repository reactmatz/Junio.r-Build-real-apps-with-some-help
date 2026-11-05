import Editor, { type OnMount } from "@monaco-editor/react";
import { ChevronRight, Circle, Code2, GitBranch, GitPullRequest, Layers, Loader2, Play, Smartphone, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Explorer } from "../components/workspace/Explorer";
import { PrPanel } from "../components/workspace/PrPanel";
import { Storyboard } from "../components/workspace/Storyboard";
import { TerminalPane } from "../components/workspace/TerminalPane";
import { Badge, Button, Progress } from "../components/ui";
import { api, errorText } from "../lib/api";
import { isDesktop } from "../lib/bridge";
import { slug, useEvent } from "../lib/hooks";
import { languageOf } from "../lib/monaco";
import type { FileNode, PullRequestReview, RepositoryAnalysis, Task } from "../lib/types";

type Tab = { path: string; value: string; saved: string };

const flatten = (n: FileNode | null): string[] => (!n ? [] : n.isDir ? (n.children ?? []).flatMap(flatten) : [n.path]);

/** Screen 2 — the guided workspace: storyboard, explorer, Monaco editor, terminal and the PR panel. */
export default function Workspace({
  projectId,
  onCompanion,
  onHome,
  header,
}: {
  projectId: string;
  onCompanion: () => void;
  onHome: () => void;
  header: (center: React.ReactNode, right: React.ReactNode) => React.ReactNode;
}) {
  const [project, setProject] = useState<RepositoryAnalysis | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tree, setTree] = useState<FileNode | null>(null);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [reviews, setReviews] = useState<PullRequestReview[]>([]);
  const [review, setReview] = useState<PullRequestReview | null>(null);
  const [showPr, setShowPr] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const editor = useRef<Parameters<OnMount>[0] | null>(null);
  const saveTimer = useRef<number | undefined>(undefined);

  const refreshTree = useCallback(() => api.listFiles(projectId).then(setTree, () => {}), [projectId]);

  useEffect(() => {
    api.getProject(projectId).then((p) => {
      setProject(p);
      const all = p.milestones.flatMap((m) => m.tasks);
      setSelectedId((all.find((t) => t.status === "active" || t.status === "inReview") ?? all.find((t) => t.status === "todo") ?? all[0])?.id ?? null);
    }, (e) => setErr(errorText(e)));
    void refreshTree();
    api.listReviews(projectId).then((r) => {
      setReviews(r);
      setReview(r[0] ?? null);
    }, () => {});
  }, [projectId, refreshTree]);

  useEvent<RepositoryAnalysis>("project", (p) => p.id === projectId && setProject(p), [projectId]);
  useEvent<PullRequestReview>("review", (r) => {
    setReviews((x) => [r, ...x.filter((y) => y.id !== r.id)]);
    setReview(r);
  });
  useEvent<{ running: boolean }>("terminal_state", ({ running }) => !running && refreshTree(), [refreshTree]);

  const all = useMemo(() => project?.milestones.flatMap((m) => m.tasks) ?? [], [project]);
  const selected: Task | null = all.find((t) => t.id === selectedId) ?? all[0] ?? null;
  const milestone = project?.milestones.find((m) => m.tasks.some((t) => t.id === selected?.id));
  const existing = useMemo(() => new Set(flatten(tree)), [tree]);
  const ghosts = selected?.filesToCreate.filter((f) => !existing.has(f)) ?? [];
  const branch = selected ? `feature/${slug(selected.title)}` : "main";
  const done = all.filter((t) => t.status === "done").length;
  const stepIndex = selected ? all.indexOf(selected) + 1 : 0;

  // ------------------------------------------------------------------ files
  const flush = useCallback(
    async (path: string, value: string) => {
      try {
        await api.writeFile(projectId, path, value);
        setTabs((ts) => ts.map((t) => (t.path === path ? { ...t, saved: value } : t)));
      } catch (e) {
        setErr(errorText(e));
      }
    },
    [projectId],
  );

  const open = async (path: string, create = false, line?: number | null) => {
    path = path.replace(/^\/+/, "");
    try {
      if (!tabs.some((t) => t.path === path)) {
        let value = "";
        if (create && !existing.has(path)) {
          await api.writeFile(projectId, path, "");
          void refreshTree();
        } else value = await api.readFile(projectId, path);
        setTabs((ts) => (ts.some((t) => t.path === path) ? ts : [...ts, { path, value, saved: value }]));
      }
      setActive(path);
      if (line)
        setTimeout(() => {
          editor.current?.revealLineInCenter(line);
          editor.current?.setPosition({ lineNumber: line, column: 1 });
          editor.current?.focus();
        }, 80);
    } catch (e) {
      setErr(errorText(e));
    }
  };

  const close = (path: string) => {
    const t = tabs.find((x) => x.path === path);
    if (t && t.value !== t.saved) void flush(t.path, t.value);
    const rest = tabs.filter((x) => x.path !== path);
    setTabs(rest);
    if (active === path) setActive(rest.at(-1)?.path ?? null);
  };

  const onChange = (value: string | undefined) => {
    if (!active) return;
    const v = value ?? "";
    setTabs((ts) => ts.map((t) => (t.path === active ? { ...t, value: v } : t)));
    clearTimeout(saveTimer.current);
    const path = active;
    saveTimer.current = window.setTimeout(() => void flush(path, v), 900); // autosave
  };

  const create = async (path: string, folder: boolean) => {
    try {
      if (folder) await api.createFolder(projectId, path);
      else await open(path, true);
      void refreshTree();
    } catch (e) {
      setErr(errorText(e));
    }
  };

  // ------------------------------------------------------------------ actions
  const saveAll = async () => {
    clearTimeout(saveTimer.current);
    await Promise.all(tabs.filter((t) => t.value !== t.saved).map((t) => flush(t.path, t.value)));
  };

  const submit = async () => {
    if (!selected) return;
    setShowPr(true);
    setReviewing(true);
    setErr(null);
    try {
      await saveAll();
      const r = await api.submitPr(projectId, selected.id);
      setReview(r);
      if (r.status === "APPROVED") {
        const next = (await api.getProject(projectId)).milestones.flatMap((m) => m.tasks).find((t) => t.status === "active");
        if (next) setSelectedId(next.id);
      }
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setReviewing(false);
    }
  };

  const testCommand = useMemo(() => {
    const s = (project?.stack ?? []).join(" ").toLowerCase();
    if (existing.has("package.json")) return "npm test";
    if (s.includes(".net") || s.includes("c#") || [...existing].some((f) => f.endsWith(".csproj") || f.endsWith(".sln"))) return "dotnet test";
    if (s.includes("python") || s.includes("django") || s.includes("fastapi")) return "pytest";
    if (s.includes("go ")) return "go test ./...";
    return "npm test";
  }, [project, existing]);

  const run = (cmd: string) => api.runCommand(projectId, cmd).catch((e) => setErr(errorText(e)));

  if (!project)
    return (
      <>
        {header(null, null)}
        <div className="flex flex-1 items-center justify-center text-fg2">{err ?? <Loader2 className="animate-spin" />}</div>
      </>
    );

  const tab = tabs.find((t) => t.path === active);

  return (
    <>
      {header(
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="truncate text-[13px] font-semibold">{project.name}</span>
          {selected ? (
            <>
              <ChevronRight size={14} className="shrink-0 text-muted" />
              <span className="hidden truncate text-[13px] text-fg2 lg:inline">{milestone?.title}</span>
              <Badge tone="violet">
                Step {stepIndex}/{all.length}
              </Badge>
              <Progress value={all.length ? done / all.length : 0} className="hidden w-20 xl:block" />
            </>
          ) : (
            <Badge>Free workspace</Badge>
          )}
        </div>,
        <>
          <span className="hidden items-center gap-1.5 rounded-md border border-line bg-elevated px-2 py-1 font-mono text-[11.5px] text-fg2 xl:flex">
            <GitBranch size={12} className="text-violet-soft" />
            {branch}
          </span>
          {isDesktop && (
            <Button size="sm" icon={Smartphone} onClick={onCompanion} className="!border-violet/45 !bg-violet/12">
              Connect Mobile Companion
            </Button>
          )}
          {isDesktop && (
            <Button size="sm" icon={Play} onClick={() => run(testCommand)} title={testCommand}>
              Run tests
            </Button>
          )}
          {selected && (
            <Button size="sm" variant="primary" icon={GitPullRequest} loading={reviewing} onClick={submit}>
              Submit PR for Review
            </Button>
          )}
        </>,
      )}

      <div className="flex min-h-0 flex-1">
        <aside className="w-[330px] shrink-0 border-r border-line bg-panel">
          {selected ? (
            <Storyboard
              key={project.id}
              project={project}
              selected={selected}
              onSelect={(t) => setSelectedId(t.id)}
              onProject={setProject}
              onOpenFile={(p, c) => void open(p, c)}
              onRun={run}
              existing={existing}
            />
          ) : (
            <div className="flex flex-col gap-4 p-5">
              <div className="flex items-center gap-2">
                <Layers size={16} className="text-violet-soft" />
                <span className="text-sm font-semibold">No storyboard yet</span>
              </div>
              <p className="text-[13px] leading-relaxed text-fg2">
                This is a free workspace: write code, create files and run commands in the terminal. Analyze a GitHub repository to get a guided, step-by-step course with Pull
                Request reviews.
              </p>
              <Button variant="primary" size="sm" icon={Sparkles} onClick={onHome}>
                Analyze a repository
              </Button>
            </div>
          )}
        </aside>
        <aside className="w-[220px] shrink-0 border-r border-line bg-panel">
          <Explorer
            tree={tree}
            active={active}
            ghosts={ghosts}
            onOpen={(p) => void open(p)}
            onCreate={(p, f) => void create(p, f)}
            onRefresh={() => void refreshTree()}
            onReveal={() => void api.revealWorkspace(projectId)}
          />
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex shrink-0 overflow-x-auto border-b border-line bg-panel">
            {tabs.map((t) => (
              <div key={t.path} className={`group flex items-center gap-2 border-r border-line px-3 py-2 text-xs ${t.path === active ? "bg-canvas text-fg" : "text-muted hover:text-fg2"}`}>
                <button onClick={() => setActive(t.path)} className="flex items-center gap-2" title={t.path}>
                  <Code2 size={12} className={t.path === active ? "text-violet-soft" : ""} />
                  {t.path.split("/").pop()}
                </button>
                <button onClick={() => close(t.path)} aria-label={`Close ${t.path}`} className="text-muted hover:text-fg">
                  {t.value !== t.saved ? <Circle size={8} className="fill-current group-hover:hidden" /> : null}
                  <X size={12} className={t.value !== t.saved ? "hidden group-hover:block" : ""} />
                </button>
              </div>
            ))}
          </div>
          {tab ? (
            <>
              <div className="flex items-center gap-1.5 px-4 py-1.5 font-mono text-[11px] text-muted">{tab.path.split("/").join("  ›  ")}</div>
              <div className="min-h-0 flex-1">
                <Editor
                  path={tab.path}
                  value={tab.value}
                  language={languageOf(tab.path)}
                  theme="junior"
                  onChange={onChange}
                  onMount={(ed, monaco) => {
                    editor.current = ed;
                    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => void saveAll());
                  }}
                  options={{
                    fontFamily: '"JetBrains Mono Variable", Consolas, monospace',
                    fontSize: 13,
                    lineHeight: 20,
                    minimap: { enabled: false },
                    scrollBeyondLastLine: false,
                    smoothScrolling: true,
                    padding: { top: 10 },
                    tabSize: 2,
                    renderLineHighlight: "line",
                    automaticLayout: true,
                  }}
                />
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-fg2">
              <Code2 size={28} className="text-muted" />
              <div className="text-sm">{selected ? "Open a file from the explorer, or create the first file of this task." : "Open a file from the explorer, or create a new one."}</div>
              {ghosts[0] && (
                <Button variant="primary" size="sm" onClick={() => void open(ghosts[0], true)}>
                  Create {ghosts[0]}
                </Button>
              )}
            </div>
          )}
          {err && (
            <div className="flex items-center gap-2 border-t border-red/30 bg-red/8 px-4 py-2 text-xs text-red">
              <span className="flex-1">{err}</span>
              <button onClick={() => setErr(null)}>
                <X size={13} />
              </button>
            </div>
          )}
          <TerminalPane projectId={projectId} height={220} />
        </main>

        {showPr && (
          <aside className="w-[380px] shrink-0 border-l border-line bg-panel shadow-[-12px_0_32px] shadow-canvas/60">
            <PrPanel
              reviews={reviews}
              selected={reviewing ? (reviews.find((r) => r.taskId === selected?.id && r.id === review?.id) ?? null) : review}
              onSelect={setReview}
              branch={branch}
              reviewing={reviewing}
              onRerun={submit}
              onClose={() => setShowPr(false)}
              onOpenFile={(p, l) => void open(p, false, l)}
            />
          </aside>
        )}
        {!showPr && reviews.length > 0 && (
          <button
            onClick={() => setShowPr(true)}
            className="absolute right-4 bottom-12 z-10 flex items-center gap-2 rounded-xl border border-line bg-elevated px-3 py-2 text-xs shadow-xl"
          >
            <GitPullRequest size={14} className={reviews[0].status === "APPROVED" ? "text-green" : "text-amber"} />
            PR #{reviews[0].number} · {reviews[0].status === "APPROVED" ? "Approved" : "Changes requested"}
          </button>
        )}
      </div>
    </>
  );
}
