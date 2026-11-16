import Editor, { type OnMount } from "@monaco-editor/react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  ClipboardCopy,
  Eye,
  FileUp,
  Lightbulb,
  Loader2,
  Play,
  RotateCcw,
  Trash2,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Card, Markdown, Progress, SectionLabel } from "../components/ui";
import { api, errorText } from "../lib/api";
import {
  BUILT_IN,
  COURSE_PROMPT,
  RUNNABLE,
  buildDoc,
  grade,
  monacoLang,
  summarize,
  type Course,
  type CourseProgress,
  type CourseSummary,
  type Grade,
  type Lesson,
} from "../lib/courses";
import "../lib/monaco"; // offline Monaco + the "junior" theme

/** Learn — text lessons with a code editor to practice each concept (like freeCodeCamp), from built-in or imported JSON courses. */
export default function Learn({ header }: { header: (center?: React.ReactNode, right?: React.ReactNode) => React.ReactNode }) {
  const [open, setOpen] = useState<Course | null>(null);
  return open ? (
    <CourseView course={open} onBack={() => setOpen(null)} header={header} />
  ) : (
    <>
      {header()}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Library onOpen={setOpen} />
      </div>
    </>
  );
}

// ------------------------------------------------------------------ library

function Library({ onOpen }: { onOpen: (c: Course) => void }) {
  const [imported, setImported] = useState<CourseSummary[]>([]);
  const [done, setDone] = useState<Record<string, number>>({});
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const refresh = useCallback(() => {
    api.listCourses().then(
      (r) => {
        setImported(r.courses);
        setDone(r.done);
      },
      (e) => setErr(errorText(e)),
    );
  }, []);
  useEffect(refresh, [refresh]);

  const courses = [...BUILT_IN.map((c) => summarize(c, true)), ...imported.filter((c) => !BUILT_IN.some((b) => b.id === c.id))];

  const openCourse = async (s: CourseSummary) => {
    const builtIn = BUILT_IN.find((c) => c.id === s.id);
    if (builtIn) return onOpen(builtIn);
    setBusy(s.id);
    try {
      onOpen(await api.getCourse(s.id));
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const importFile = async (f: File) => {
    setErr(null);
    setNote(null);
    try {
      const c = await api.importCourse(await f.text());
      setNote(`Imported "${c.title}": ${c.modules.length} modules, ${c.modules.reduce((n, m) => n + m.lessons.length, 0)} lessons.`);
      refresh();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      if (file.current) file.current.value = "";
    }
  };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(COURSE_PROMPT);
      setNote("Prompt copied. Paste it in any AI chat, write the topic, save the answer as a .json file and import it here.");
    } catch {
      setErr("Couldn't copy. Open docs/course-format.md for the prompt.");
    }
  };

  const remove = async (id: string) => {
    try {
      await api.deleteCourse(id);
      setConfirmDelete(null);
      refresh();
    } catch (e) {
      setErr(errorText(e));
    }
  };

  return (
    <div className="mx-auto flex max-w-[1100px] flex-col gap-10 px-4 py-10 md:px-12 md:py-14">
      <div className="flex flex-col items-center gap-4 text-center">
        <Badge tone="green">
          <BookOpen size={12} /> Learn by typing
        </Badge>
        <h1 className="text-[30px] leading-[1.15] font-bold tracking-[-0.8px] md:text-[40px]">
          Read the concept.
          <br />
          Type it until it sticks.
        </h1>
        <p className="max-w-[620px] text-[15px] leading-relaxed text-fg2">
          Every lesson explains one idea in plain text, then you practice it in the editor and Junio.r checks your code. Bring any course: ask an AI to write one in the course
          format and import the JSON.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="primary" icon={FileUp} onClick={() => file.current?.click()}>
            Import course (.json)
          </Button>
          <Button icon={ClipboardCopy} onClick={copyPrompt}>
            Copy AI prompt
          </Button>
          <input
            ref={file}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importFile(f);
            }}
          />
        </div>
        {note && <p className="text-sm text-green">{note}</p>}
        {err && <p className="text-sm text-red">{err}</p>}
      </div>

      <div className="flex flex-col gap-3">
        <SectionLabel>Courses</SectionLabel>
        {courses.length === 0 && (
          <Card className="p-5 text-sm text-muted">No courses yet. Use Import course (.json) to add one.</Card>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          {courses.map((c) => {
            const d = done[c.id] ?? 0;
            return (
              <Card key={c.id} className="flex flex-col gap-3 p-5">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-bold">{c.title}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-muted">
                      {c.modules} modules · {c.lessons} lessons{c.level ? ` · ${c.level}` : ""}
                    </div>
                  </div>
                  <Badge tone={c.builtIn ? "violet" : "neutral"}>{c.builtIn ? "Built-in" : "Imported"}</Badge>
                </div>
                <p className="text-[13px] leading-relaxed text-fg2">{c.description}</p>
                <div className="flex flex-wrap gap-1.5">
                  {c.tags.map((t) => (
                    <Badge key={t}>{t}</Badge>
                  ))}
                </div>
                <div className="mt-auto flex items-center gap-3 pt-1">
                  <Progress value={c.lessons ? d / c.lessons : 0} tone="bg-green" className="flex-1" />
                  <span className="font-mono text-[11px] text-muted">
                    {d}/{c.lessons}
                  </span>
                  {!c.builtIn &&
                    (confirmDelete === c.id ? (
                      <Button size="sm" variant="danger" onClick={() => void remove(c.id)}>
                        Delete course
                      </Button>
                    ) : (
                      <button title="Delete course" onClick={() => setConfirmDelete(c.id)} className="rounded-md p-1.5 text-muted hover:bg-elevated hover:text-red">
                        <Trash2 size={14} />
                      </button>
                    ))}
                  <Button size="sm" variant="primary" icon={ArrowRight} loading={busy === c.id} onClick={() => void openCourse(c)}>
                    {d ? "Continue" : "Start"}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ course

function CourseView({ course, onBack, header }: { course: Course; onBack: () => void; header: (center?: React.ReactNode, right?: React.ReactNode) => React.ReactNode }) {
  const lessons = useMemo(() => course.modules.flatMap((m) => m.lessons.map((l) => ({ ...l, moduleId: m.id }))), [course]);
  const [progress, setProgress] = useState<CourseProgress>({ lessons: {} });
  const [current, setCurrent] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    api.courseProgress(course.id).then(
      (p) => {
        setProgress(p);
        const firstOpen = lessons.find((l) => !p.lessons[l.id]?.done)?.id;
        setCurrent(p.lastLessonId && lessons.some((l) => l.id === p.lastLessonId) ? p.lastLessonId : (firstOpen ?? lessons[0]?.id ?? null));
      },
      () => setCurrent(lessons[0]?.id ?? null),
    );
  }, [course.id, lessons]);

  const index = lessons.findIndex((l) => l.id === current);
  const lesson = index >= 0 ? lessons[index] : null;
  const doneCount = lessons.filter((l) => progress.lessons[l.id]?.done).length;

  const save = useCallback(
    (lessonId: string, change: { code?: string; done?: boolean }) =>
      api.saveLesson(course.id, lessonId, change).then(setProgress, () => {
        // progress is a convenience: the lesson keeps working if saving fails
      }),
    [course.id],
  );

  const go = (i: number) => {
    const l = lessons[i];
    if (!l) return;
    setCurrent(l.id);
    void save(l.id, {});
  };

  return (
    <>
      {header(
        <div className="flex min-w-0 items-center gap-2 text-[12.5px]">
          <button onClick={onBack} className="flex items-center gap-1 rounded-md px-2 py-1 text-muted hover:bg-elevated hover:text-fg">
            <ArrowLeft size={14} /> Courses
          </button>
          <span className="truncate font-semibold">{course.title}</span>
        </div>,
      )}
      <div className="flex min-h-0 flex-1">
        {/* lesson list */}
        <aside className="hidden w-[280px] shrink-0 flex-col border-r border-line bg-panel md:flex">
          <div className="flex flex-col gap-2 border-b border-line p-4">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-semibold">Progress</span>
              <span className="font-mono text-muted">
                {doneCount}/{lessons.length}
              </span>
            </div>
            <Progress value={lessons.length ? doneCount / lessons.length : 0} tone="bg-green" />
          </div>
          <nav className="min-h-0 flex-1 overflow-y-auto p-2">
            {course.modules.map((m, mi) => (
              <div key={m.id} className="mb-1">
                <button
                  onClick={() => setCollapsed((c) => ({ ...c, [m.id]: !c[m.id] }))}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[12px] font-semibold text-fg2 hover:bg-elevated"
                >
                  <ChevronDown size={13} className={`shrink-0 transition ${collapsed[m.id] ? "-rotate-90" : ""}`} />
                  <span className="min-w-0 flex-1 truncate">
                    {mi + 1}. {m.title}
                  </span>
                  <span className="font-mono text-[10px] text-muted">
                    {m.lessons.filter((l) => progress.lessons[l.id]?.done).length}/{m.lessons.length}
                  </span>
                </button>
                {!collapsed[m.id] &&
                  m.lessons.map((l) => {
                    const isDone = progress.lessons[l.id]?.done;
                    return (
                      <button
                        key={l.id}
                        onClick={() => go(lessons.findIndex((x) => x.id === l.id))}
                        className={`flex w-full items-center gap-2 rounded-md py-1.5 pr-2 pl-7 text-left text-[12.5px] transition ${l.id === current ? "bg-elevated text-fg" : "text-fg2 hover:bg-elevated/60"}`}
                      >
                        {isDone ? <CheckCircle2 size={13} className="shrink-0 text-green" /> : <Circle size={13} className="shrink-0 text-faint" />}
                        <span className="truncate">{l.title}</span>
                      </button>
                    );
                  })}
              </div>
            ))}
          </nav>
        </aside>

        {/* lesson */}
        {lesson ? (
          <LessonView
            key={lesson.id}
            lesson={lesson}
            moduleTitle={course.modules.find((m) => m.id === lesson.moduleId)?.title ?? ""}
            position={`${index + 1} of ${lessons.length}`}
            savedCode={progress.lessons[lesson.id]?.code ?? null}
            done={!!progress.lessons[lesson.id]?.done}
            onSave={(change) => save(lesson.id, change)}
            onPrev={index > 0 ? () => go(index - 1) : null}
            onNext={index < lessons.length - 1 ? () => go(index + 1) : null}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center text-fg2">
            <Loader2 className="animate-spin" />
          </div>
        )}
      </div>
    </>
  );
}

// ------------------------------------------------------------------ lesson

function LessonView({
  lesson,
  moduleTitle,
  position,
  savedCode,
  done,
  onSave,
  onPrev,
  onNext,
}: {
  lesson: Lesson;
  moduleTitle: string;
  position: string;
  savedCode: string | null;
  done: boolean;
  onSave: (change: { code?: string; done?: boolean }) => Promise<void>;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
}) {
  const ex = lesson.exercise ?? null;
  const runs = !!ex && RUNNABLE.has(ex.language) && ex.preview !== "none";
  const [code, setCode] = useState(savedCode ?? ex?.starter ?? "");
  const [result, setResult] = useState<Grade | null>(null);
  const [checking, setChecking] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [confirmSolution, setConfirmSolution] = useState(false);
  const [logs, setLogs] = useState<{ level: string; text: string }[]>([]);
  const [doc, setDoc] = useState<string | null>(null);
  const [panel, setPanel] = useState<"preview" | "console">(ex?.language === "javascript" && !ex.html ? "console" : "preview");
  const frame = useRef<HTMLIFrameElement>(null);
  const token = useRef("");
  const pending = useRef<((r: boolean[] | null) => void) | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const scroller = useRef<HTMLDivElement>(null);

  // Messages from the sandboxed preview: console output and test results.
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { __junior?: string; type?: string; level?: string; text?: string; results?: boolean[] };
      if (!d || d.__junior !== token.current || e.source !== frame.current?.contentWindow) return;
      if (d.type === "log") setLogs((l) => [...l.slice(-199), { level: d.level ?? "log", text: d.text ?? "" }]);
      if (d.type === "results" && pending.current) {
        pending.current(d.results ?? null);
        pending.current = null;
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  const render = useCallback(
    async (source: string, tests: string[]) => {
      if (!ex || !runs) return;
      token.current = Math.random().toString(36).slice(2);
      setLogs([]);
      setDoc(await buildDoc(ex, source, tests, token.current));
    },
    [ex, runs],
  );

  // Live preview while typing (no tests).
  useEffect(() => {
    if (!runs) return;
    const t = setTimeout(() => {
      if (!pending.current) void render(code, []); // a check is running: don't replace its page
    }, 450);
    return () => clearTimeout(t);
  }, [code, runs, render]);

  const change = (v: string) => {
    setCode(v);
    setResult(null);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void onSave({ code: v }), 800);
  };
  useEffect(() => () => clearTimeout(saveTimer.current), []);

  const check = async () => {
    if (!ex) return;
    setChecking(true);
    const tests = ex.checks.filter((c) => c.type === "js").map((c) => c.code ?? "");
    let sandbox: boolean[] | null = null;
    if (runs && tests.length) {
      sandbox = await new Promise<boolean[] | null>((resolve) => {
        const timer = setTimeout(() => {
          pending.current = null;
          resolve(null); // a long loop or a crash: those checks fail
        }, 5000);
        pending.current = (r) => {
          clearTimeout(timer);
          resolve(r);
        };
        void render(code, tests);
      });
    }
    const g = grade(ex, code, sandbox);
    setResult(g);
    setChecking(false);
    if (g.passed && !done) void onSave({ code, done: true });
    requestAnimationFrame(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" }));
  };
  const checkRef = useRef(check);
  checkRef.current = check;

  const onMount: OnMount = (ed, monaco) => {
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => void checkRef.current());
  };

  return (
    <div ref={scroller} className="min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[980px] flex-col gap-6 px-5 py-8 md:px-10">
        {/* text */}
        <div className="flex flex-col gap-2">
          <div className="font-mono text-[11px] text-muted">
            {moduleTitle} · lesson {position}
          </div>
          <h1 className="flex items-center gap-2 text-[26px] font-bold tracking-[-0.5px]">
            {lesson.title}
            {done && <CheckCircle2 size={20} className="text-green" />}
          </h1>
        </div>
        <div className="selectable text-[14.5px] leading-[1.75] text-fg2">
          <Markdown text={lesson.content} />
        </div>

        {/* exercise */}
        {ex && (
          <div className="flex flex-col gap-3">
            <Card className="flex gap-3 border-violet/30 bg-violet/5 p-4">
              <Play size={16} className="mt-0.5 shrink-0 text-violet-soft" />
              <div className="flex-1 text-[13.5px] leading-relaxed">
                <div className="mb-1 text-[11px] font-semibold tracking-wide text-violet-soft uppercase">Your turn</div>
                <Markdown text={ex.instructions || "Practice the concept above in the editor."} />
              </div>
            </Card>

            <div className={`grid gap-3 ${runs ? "lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]" : ""}`}>
              <div className="overflow-hidden rounded-xl border border-line bg-canvas">
                <div className="flex items-center gap-2 border-b border-line bg-panel px-3 py-1.5 font-mono text-[11px] text-muted">
                  <span className="flex-1">{ex.language}</span>
                  <button
                    title="Start over with the original code"
                    onClick={() => change(ex.starter ?? "")}
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-elevated hover:text-fg"
                  >
                    <RotateCcw size={12} /> Reset
                  </button>
                </div>
                <div className="h-[340px]">
                  <Editor
                    value={code}
                    language={monacoLang(ex.language)}
                    theme="junior"
                    onChange={(v) => change(v ?? "")}
                    onMount={onMount}
                    options={{
                      fontFamily: '"JetBrains Mono Variable", Consolas, monospace',
                      fontSize: 13,
                      lineHeight: 20,
                      minimap: { enabled: false },
                      scrollBeyondLastLine: false,
                      padding: { top: 10 },
                      tabSize: 2,
                      wordWrap: "on",
                      automaticLayout: true,
                    }}
                  />
                </div>
              </div>

              {runs && (
                <div className="flex min-h-[220px] flex-col overflow-hidden rounded-xl border border-line bg-panel">
                  <div className="flex items-center gap-1 border-b border-line px-2 py-1">
                    {(["preview", "console"] as const).map((p) => (
                      <button
                        key={p}
                        onClick={() => setPanel(p)}
                        className={`rounded-md px-2.5 py-1 text-[11.5px] font-medium capitalize ${panel === p ? "bg-elevated text-fg" : "text-muted hover:text-fg2"}`}
                      >
                        {p}
                        {p === "console" && logs.length > 0 && <span className="ml-1 font-mono text-[10px] text-muted">{logs.length}</span>}
                      </button>
                    ))}
                  </div>
                  <div className="relative min-h-0 flex-1">
                    {doc && (
                      <iframe
                        ref={frame}
                        title="Preview"
                        sandbox="allow-scripts"
                        srcDoc={doc}
                        className={`absolute inset-0 h-full w-full border-0 bg-panel ${panel === "preview" ? "" : "invisible"}`}
                      />
                    )}
                    {panel === "console" && (
                      <div className="absolute inset-0 overflow-y-auto p-3 font-mono text-[12px] leading-relaxed">
                        {logs.length === 0 ? (
                          <span className="text-muted">Nothing printed yet. Use console.log(...)</span>
                        ) : (
                          logs.map((l, i) => (
                            <div key={i} className={`selectable whitespace-pre-wrap ${l.level === "error" ? "text-red" : l.level === "warn" ? "text-amber" : "text-fg"}`}>
                              {l.text}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* actions */}
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" icon={Check} loading={checking} onClick={() => void check()}>
                Check code
              </Button>
              <span className="hidden font-mono text-[11px] text-muted sm:inline">Ctrl+Enter</span>
              <div className="flex-1" />
              {ex.hint && (
                <Button variant="ghost" size="sm" icon={Lightbulb} onClick={() => setShowHint((s) => !s)}>
                  Hint
                </Button>
              )}
              {ex.solution &&
                (confirmSolution ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={Eye}
                    onClick={() => {
                      change(ex.solution ?? "");
                      setConfirmSolution(false);
                    }}
                  >
                    Replace my code with the solution
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" icon={Eye} onClick={() => setConfirmSolution(true)}>
                    Show solution
                  </Button>
                ))}
            </div>
            {!runs && <p className="text-[12px] text-muted">This exercise is checked by reading your code.</p>}
            {showHint && ex.hint && (
              <Card className="flex gap-2 border-amber/30 bg-amber/5 p-3 text-[13px] text-fg2">
                <Lightbulb size={15} className="mt-0.5 shrink-0 text-amber" />
                <Markdown text={ex.hint} />
              </Card>
            )}

            {/* results */}
            {result && (
              <Card className={`flex flex-col gap-2 p-4 ${result.passed ? "border-green/40 bg-green/5" : ""}`}>
                <div className={`text-[13px] font-semibold ${result.passed ? "text-green" : "text-fg"}`}>
                  {result.passed ? "All checks passed. Lesson complete!" : `${result.results.filter((r) => r.passed).length} of ${result.results.length} checks passed`}
                </div>
                {result.results.map((r, i) => (
                  <div key={i} className="flex items-start gap-2 text-[13px]">
                    {r.passed ? <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-green" /> : <XCircle size={15} className="mt-0.5 shrink-0 text-red" />}
                    <span className={r.passed ? "text-fg2" : "text-fg"}>{r.message}</span>
                  </div>
                ))}
              </Card>
            )}
          </div>
        )}

        {/* navigation */}
        <div className="flex items-center justify-between border-t border-line pt-5">
          <Button variant="ghost" icon={ArrowLeft} disabled={!onPrev} onClick={() => onPrev?.()}>
            Previous
          </Button>
          {!ex && !done && (
            <Button variant="secondary" icon={Check} onClick={() => void onSave({ done: true })}>
              Mark as read
            </Button>
          )}
          <Button variant={result?.passed || done ? "primary" : "secondary"} disabled={!onNext} onClick={() => onNext?.()}>
            Next lesson <ArrowRight size={15} />
          </Button>
        </div>
      </div>
    </div>
  );
}
