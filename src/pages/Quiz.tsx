import { ArrowLeft, ArrowRight, Check, ChevronDown, ClipboardCopy, FileUp, Layers, NotebookPen, Pencil, RotateCcw, Shuffle, Sparkles, Target, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Card, Markdown, Progress, SectionLabel } from "../components/ui";
import { api, errorText } from "../lib/api";
import { fencePlainCode, htmlToMarkdown } from "../lib/highlight";
import { aiContext, MASTERED_BOX, QUIZ_PROMPT, pick, review, shuffle, stats, when, type CardNote, type Deck, type DeckProgress, type DeckSummary, type Mode, type QuizCard } from "../lib/quizzes";

type Header = (center?: React.ReactNode, right?: React.ReactNode) => React.ReactNode;

/** Quiz — flashcard decks with spaced repetition: flip cards you grade yourself and multiple-choice cards the app grades. */
export default function Quiz({ header, active }: { header: Header; active: boolean }) {
  const [deck, setDeck] = useState<Deck | null>(null);
  return deck ? (
    <DeckView deck={deck} onBack={() => setDeck(null)} header={header} active={active} />
  ) : (
    <>
      {header()}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Library onOpen={setDeck} />
      </div>
    </>
  );
}

// ------------------------------------------------------------------ library

function Library({ onOpen }: { onOpen: (d: Deck) => void }) {
  const [decks, setDecks] = useState<DeckSummary[]>([]);
  const [progress, setProgress] = useState<Record<string, DeckProgress>>({});
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const refresh = useCallback(() => {
    api.listQuizzes().then(
      (r) => {
        setDecks(r.decks);
        setProgress(r.progress);
      },
      (e) => setErr(errorText(e)),
    );
  }, []);
  useEffect(refresh, [refresh]);

  const open = async (id: string) => {
    setBusy(id);
    try {
      onOpen(await api.getQuiz(id));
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
      const d = await api.importQuiz(await f.text());
      setNote(`Imported "${d.title}": ${d.cards.length} cards.`);
      refresh();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      if (file.current) file.current.value = "";
    }
  };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(QUIZ_PROMPT);
      setNote("Prompt copied. Paste it in any AI chat, write the topic, save the answer as a .json file and import it here.");
    } catch {
      setErr("Couldn't copy. Open docs/quiz-format.md for the prompt.");
    }
  };

  const remove = async (id: string) => {
    try {
      await api.deleteQuiz(id);
      setConfirmDelete(null);
      refresh();
    } catch (e) {
      setErr(errorText(e));
    }
  };

  return (
    <div className="mx-auto flex max-w-[1100px] flex-col gap-10 px-4 py-10 md:px-12 md:py-14">
      <div className="flex flex-col items-center gap-4 text-center">
        <Badge tone="amber">
          <Layers size={12} /> Flashcards
        </Badge>
        <h1 className="text-[30px] leading-[1.15] font-bold tracking-[-0.8px] md:text-[40px]">
          Answer from memory.
          <br />
          See it again before you forget.
        </h1>
        <p className="max-w-[620px] text-[15px] leading-relaxed text-fg2">
          Each deck mixes flip cards and multiple-choice questions. Cards you get right come back later and later; cards you miss come back today. Ask an AI to write a deck in
          the quiz format and import the JSON.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="primary" icon={FileUp} onClick={() => file.current?.click()}>
            Import deck (.json)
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
        <SectionLabel>Decks</SectionLabel>
        {decks.length === 0 && <Card className="p-5 text-sm text-muted">No decks yet. Use Import deck (.json) to add one.</Card>}
        <div className="grid gap-3 md:grid-cols-2">
          {decks.map((d) => {
            const p = progress[d.id];
            const seen = p ? Object.values(p) : [];
            const mastered = seen.filter((s) => s.box >= MASTERED_BOX).length;
            const due = seen.filter((s) => new Date(s.due).getTime() <= Date.now()).length;
            const fresh = Math.max(0, d.cards - seen.length);
            return (
              <Card key={d.id} className="flex flex-col gap-3 p-5">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-bold">{d.title}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-muted">
                      {d.cards} cards · {fresh} new · {due} to review
                    </div>
                  </div>
                  {due + fresh > 0 ? <Badge tone="amber">{due + fresh} waiting</Badge> : <Badge tone="green">All caught up</Badge>}
                </div>
                {d.description && <p className="text-[13px] leading-relaxed text-fg2">{d.description}</p>}
                <div className="flex flex-wrap gap-1.5">
                  {d.tags.map((t) => (
                    <Badge key={t}>{t}</Badge>
                  ))}
                </div>
                <div className="mt-auto flex items-center gap-3 pt-1">
                  <Progress value={d.cards ? mastered / d.cards : 0} tone="bg-green" className="flex-1" />
                  <span className="font-mono text-[11px] text-muted" title="Mastered cards">
                    {mastered}/{d.cards}
                  </span>
                  {confirmDelete === d.id ? (
                    <Button size="sm" variant="danger" onClick={() => void remove(d.id)}>
                      Delete deck
                    </Button>
                  ) : (
                    <button title="Delete deck" onClick={() => setConfirmDelete(d.id)} className="rounded-md p-1.5 text-muted hover:bg-elevated hover:text-red">
                      <Trash2 size={14} />
                    </button>
                  )}
                  <Button size="sm" variant="primary" icon={ArrowRight} loading={busy === d.id} onClick={() => void open(d.id)}>
                    Open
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

// ------------------------------------------------------------------ deck

const SIZES = [10, 20, 40, 0]; // 0 = every card

function DeckView({ deck, onBack, header, active }: { deck: Deck; onBack: () => void; header: Header; active: boolean }) {
  const [progress, setProgress] = useState<DeckProgress>({});
  const [topic, setTopic] = useState<string | null>(null);
  const [size, setSize] = useState(20);
  const [session, setSession] = useState<{ cards: QuizCard[]; mode: Mode } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    api.listQuizzes().then(
      (r) => setProgress(r.progress[deck.id] ?? {}),
      (e) => setErr(errorText(e)),
    );
  }, [deck.id]);
  useEffect(load, [load]);

  const topics = useMemo(() => [...new Set(deck.cards.map((c) => c.topic).filter(Boolean))], [deck]);
  const cards = useMemo(() => (topic ? deck.cards.filter((c) => c.topic === topic) : deck.cards), [deck, topic]);
  const st = stats(
    cards.map((c) => c.id),
    progress,
  );
  const limit = size || cards.length;
  const missed = pick(cards, progress, "missed", cards.length).length;
  const waiting = st.due + st.fresh;

  const start = (mode: Mode) => {
    const picked = pick(cards, progress, mode, limit);
    if (picked.length) setSession({ cards: picked, mode });
  };

  if (session)
    return (
      <Session
        key={session.cards.map((c) => c.id).join()}
        deck={deck}
        cards={session.cards}
        progress={progress}
        active={active}
        header={header}
        onSaved={(id, s) => setProgress((p) => ({ ...p, [id]: s }))}
        onExit={() => {
          setSession(null);
          load();
        }}
        onAgain={() => {
          const again = pick(cards, progress, session.mode, limit);
          setSession(again.length ? { cards: again, mode: session.mode } : null);
        }}
      />
    );

  const tile = (label: string, value: number, tone: string) => (
    <div className="flex flex-1 flex-col gap-1 rounded-xl border border-line bg-panel px-4 py-3">
      <span className={`text-[26px] leading-none font-bold tabular-nums ${tone}`}>{value}</span>
      <span className="text-[11px] font-medium text-muted">{label}</span>
    </div>
  );

  return (
    <>
      {header(<span className="truncate text-[13px] font-semibold">{deck.title}</span>)}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[860px] flex-col gap-7 px-4 py-8 md:px-10 md:py-10">
          <div className="flex flex-col gap-3">
            <button onClick={onBack} className="flex w-fit items-center gap-1.5 text-[12.5px] text-muted hover:text-fg">
              <ArrowLeft size={14} /> All decks
            </button>
            <h1 className="text-[26px] leading-tight font-bold tracking-[-0.5px]">{deck.title}</h1>
            {deck.description && <p className="text-[14px] leading-relaxed text-fg2">{deck.description}</p>}
          </div>

          {topics.length > 1 && (
            <div className="flex flex-col gap-2">
              <SectionLabel>Topic</SectionLabel>
              <div className="flex flex-wrap gap-1.5">
                {[null, ...topics].map((t) => {
                  const ids = deck.cards.filter((c) => !t || c.topic === t).map((c) => c.id);
                  const m = ids.filter((id) => (progress[id]?.box ?? 0) >= MASTERED_BOX).length;
                  return (
                    <button
                      key={t ?? "all"}
                      onClick={() => setTopic(t)}
                      className={`rounded-lg border px-3 py-1.5 text-[12.5px] font-medium transition ${
                        topic === t ? "border-violet bg-violet/14 text-fg" : "border-line bg-panel text-fg2 hover:text-fg"
                      }`}
                    >
                      {t ?? "All topics"}
                      <span className="ml-2 font-mono text-[11px] text-muted">
                        {m}/{ids.length}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex gap-3">
            {tile("New", st.fresh, "text-violet-soft")}
            {tile("To review", st.due, "text-amber")}
            {tile("Mastered", st.mastered, "text-green")}
            {tile("Cards", st.total, "text-fg")}
          </div>

          <Card className="flex flex-col gap-4 p-5">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-bold">{waiting ? "Today's review" : "Nothing to review right now"}</div>
                <div className="mt-0.5 text-[13px] text-fg2">
                  {waiting
                    ? `${st.due} to review and ${st.fresh} new. Cards you miss come back at the end of the session.`
                    : st.next
                      ? `The next card comes back ${when(st.next)}. You can still practice everything.`
                      : "Import more cards or practice everything again."}
                </div>
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-line bg-canvas p-0.5" title="Cards per session">
                {SIZES.map((n) => (
                  <button
                    key={n}
                    onClick={() => setSize(n)}
                    className={`rounded-md px-2.5 py-1 text-[12px] font-medium ${size === n ? "bg-elevated text-fg" : "text-muted hover:text-fg2"}`}
                  >
                    {n || "All"}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" size="lg" icon={Sparkles} disabled={!waiting} onClick={() => start("review")}>
                Review {Math.min(waiting, limit) || ""}
              </Button>
              <Button size="lg" icon={Shuffle} onClick={() => start("all")}>
                Practice everything
              </Button>
              <Button size="lg" icon={Target} disabled={!missed} onClick={() => start("missed")}>
                Weak cards {missed || ""}
              </Button>
            </div>
          </Card>

          {err && <p className="text-sm text-red">{err}</p>}

          <div className="flex items-center gap-3 text-[12.5px] text-muted">
            <span className="flex-1">Right answers move a card up a box: it comes back in 1, 3, 7, 14 and 30 days. Box 4 counts as mastered.</span>
            {confirmReset ? (
              <Button
                size="sm"
                variant="danger"
                onClick={() =>
                  void api.resetQuiz(deck.id).then(
                    () => {
                      setProgress({});
                      setConfirmReset(false);
                    },
                    (e) => setErr(errorText(e)),
                  )
                }
              >
                Reset this deck's progress
              </Button>
            ) : (
              <Button size="sm" variant="ghost" icon={RotateCcw} disabled={!Object.keys(progress).length} onClick={() => setConfirmReset(true)}>
                Reset progress
              </Button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ session

interface Shown {
  card: QuizCard;
  order: number[]; // choice: option indexes in display order
  retry: boolean; // already answered in this session: practice only, the schedule doesn't change
}

const show = (card: QuizCard, retry = false): Shown => ({ card, retry, order: shuffle(card.options.map((_, i) => i)) });

function Session({
  deck,
  cards,
  progress,
  active,
  header,
  onSaved,
  onExit,
  onAgain,
}: {
  deck: Deck;
  cards: QuizCard[];
  progress: DeckProgress;
  active: boolean;
  header: Header;
  onSaved: (cardId: string, s: DeckProgress[string]) => void;
  onExit: () => void;
  onAgain: () => void;
}) {
  const [queue, setQueue] = useState<Shown[]>(() => cards.map((c) => show(c)));
  const [at, setAt] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [picked, setPicked] = useState<number | null>(null); // choice: the option index picked
  const [right, setRight] = useState<string[]>([]);
  const [wrong, setWrong] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, CardNote>>({});

  useEffect(() => {
    api.quizNotes(deck.id).then(setNotes, () => undefined);
  }, [deck.id]);

  const cur = queue[at];
  const done = at >= queue.length;

  /** Records the first answer of a card and re-queues a miss. */
  const answer = useCallback(
    (ok: boolean) => {
      if (!cur) return;
      if (!cur.retry) {
        (ok ? setRight : setWrong)((l) => [...l, cur.card.id]);
        const next = review(progress[cur.card.id], ok);
        api.saveQuizCard(deck.id, cur.card.id, { ...next, right: ok }).then(
          (s) => onSaved(cur.card.id, s),
          (e) => setErr(errorText(e)),
        );
      }
      if (!ok) setQueue((q) => [...q, show(cur.card, true)]);
    },
    [cur, deck.id, progress, onSaved],
  );

  const next = useCallback(() => {
    setRevealed(false);
    setPicked(null);
    setAt((i) => i + 1);
  }, []);

  const choose = useCallback(
    (optionIndex: number) => {
      if (!cur || picked !== null) return;
      setPicked(optionIndex);
      answer(optionIndex === cur.card.answer);
    },
    [cur, picked, answer],
  );

  const grade = useCallback(
    (ok: boolean) => {
      answer(ok);
      next();
    },
    [answer, next],
  );

  useEffect(() => {
    if (!active || done) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !cur) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      const advance = e.key === " " || e.key === "Enter";
      (document.activeElement as HTMLElement | null)?.blur?.(); // so Space doesn't also click the focused button
      if (cur.card.type === "flip") {
        if (!revealed && advance) setRevealed(true);
        else if (revealed && e.key === "1") grade(false);
        else if (revealed && (e.key === "2" || advance)) grade(true);
        else return;
      } else {
        const n = Number(e.key);
        if (picked === null && n >= 1 && n <= cur.order.length) choose(cur.order[n - 1]);
        else if (picked !== null && advance) next();
        else return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, done, cur, revealed, picked, grade, choose, next]);

  const bar = (
    <div className="flex w-full max-w-[420px] items-center gap-3">
      <Progress value={queue.length ? Math.min(at, queue.length) / queue.length : 0} tone="bg-amber" className="flex-1" />
      <span className="font-mono text-[11px] text-muted">
        {Math.min(at + 1, queue.length)}/{queue.length}
      </span>
    </div>
  );
  const exit = (
    <Button size="sm" variant="ghost" icon={X} onClick={onExit}>
      End session
    </Button>
  );

  if (done) {
    const total = right.length + wrong.length;
    const missed = cards.filter((c) => wrong.includes(c.id));
    return (
      <>
        {header(<span className="truncate text-[13px] font-semibold">{deck.title}</span>)}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-[640px] flex-col items-center gap-6 px-4 py-12 text-center">
            <Badge tone={wrong.length ? "amber" : "green"}>{wrong.length ? "Session done" : "Perfect session"}</Badge>
            <div>
              <div className="text-[56px] leading-none font-bold tabular-nums">
                {right.length}
                <span className="text-muted">/{total}</span>
              </div>
              <p className="mt-2 text-[14px] text-fg2">right on the first try{total ? ` · ${Math.round((right.length / total) * 100)}%` : ""}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="primary" size="lg" icon={ArrowRight} onClick={onAgain}>
                Next session
              </Button>
              <Button size="lg" onClick={onExit}>
                Back to the deck
              </Button>
            </div>
            {missed.length > 0 && (
              <div className="flex w-full flex-col gap-2 text-left">
                <SectionLabel>Missed: these come back today</SectionLabel>
                {missed.map((c) => (
                  <Card key={c.id} className="flex flex-col gap-1.5 p-4">
                    <Markdown text={c.front} />
                    <div className="border-t border-line pt-2 text-green">
                      <Markdown text={c.type === "choice" ? c.options[c.answer] : c.back} />
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </div>
      </>
    );
  }

  const { card, order } = cur;
  const answered = card.type === "choice" && picked !== null;
  const correct = answered && picked === card.answer;

  return (
    <>
      {header(bar, exit)}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-[720px] flex-col justify-center gap-5 px-4 py-8">
          <div className="flex items-center gap-2">
            {card.topic && <Badge>{card.topic}</Badge>}
            <Badge tone={card.type === "flip" ? "violet" : "amber"}>{card.type === "flip" ? "Flashcard" : "Multiple choice"}</Badge>
            {cur.retry && <Badge tone="red">Again</Badge>}
            {progress[card.id] && !cur.retry && <span className="ml-auto font-mono text-[11px] text-muted">box {progress[card.id].box}/5</span>}
          </div>

          <Card className="flex flex-col gap-4 p-6 md:p-8">
            <div className="text-[17px] leading-relaxed text-fg">
              <Markdown text={card.front} />
            </div>

            {card.type === "flip" && revealed && (
              <div className="flex flex-col gap-3 border-t border-line pt-4">
                <SectionLabel>Answer</SectionLabel>
                <Markdown text={card.back} />
                {card.explanation && (
                  <div className="text-[13px] text-fg2">
                    <Markdown text={card.explanation} />
                  </div>
                )}
              </div>
            )}

            {card.type === "choice" && (
              <div className="flex flex-col gap-2">
                {order.map((oi, n) => {
                  const isRight = oi === card.answer;
                  const isPicked = oi === picked;
                  const style = !answered
                    ? "border-line bg-canvas hover:border-violet hover:bg-violet/8"
                    : isRight
                      ? "border-green bg-green/10"
                      : isPicked
                        ? "border-red bg-red/10"
                        : "border-line bg-canvas opacity-55";
                  return (
                    <button
                      key={oi}
                      disabled={answered}
                      onClick={() => choose(oi)}
                      className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-left text-[14px] transition ${style}`}
                    >
                      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded border border-line font-mono text-[11px] text-muted">
                        {answered && isRight ? <Check size={12} className="text-green" /> : answered && isPicked ? <X size={12} className="text-red" /> : n + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <Markdown text={card.options[oi]} />
                      </span>
                    </button>
                  );
                })}
                {answered && (
                  <div className="mt-2 flex flex-col gap-1.5 border-t border-line pt-4">
                    <span className={`text-[13px] font-semibold ${correct ? "text-green" : "text-red"}`}>{correct ? "Right" : "Not this time"}</span>
                    {card.explanation && (
                      <div className="text-[13px] text-fg2">
                        <Markdown text={card.explanation} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </Card>

          <CardTools
            key={card.id + (cur.retry ? "-again" : "")}
            deck={deck}
            card={card}
            note={notes[card.id]}
            onNote={(n) =>
              setNotes((all) => {
                const { [card.id]: _old, ...rest } = all;
                return n ? { ...rest, [card.id]: n } : rest;
              })
            }
          />

          <div className="flex min-h-11 flex-wrap items-center justify-center gap-2">
            {card.type === "flip" && !revealed && (
              <Button variant="primary" size="lg" onClick={() => setRevealed(true)}>
                Show answer <Kbd>Space</Kbd>
              </Button>
            )}
            {card.type === "flip" && revealed && (
              <>
                <Button variant="danger" size="lg" icon={X} onClick={() => grade(false)}>
                  Didn't know <Kbd>1</Kbd>
                </Button>
                <Button variant="success" size="lg" icon={Check} onClick={() => grade(true)}>
                  Knew it <Kbd>2</Kbd>
                </Button>
              </>
            )}
            {answered && (
              <Button variant="primary" size="lg" icon={ArrowRight} onClick={next}>
                {at + 1 >= queue.length ? "Finish" : "Next"} <Kbd>Enter</Kbd>
              </Button>
            )}
            {card.type === "choice" && !answered && <span className="text-[12px] text-muted">Pick an option, or press 1–{order.length}</span>}
          </div>
          {err && <p className="text-center text-sm text-red">{err}</p>}
        </div>
      </div>
    </>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="ml-1 rounded border border-fg/20 px-1.5 py-px font-mono text-[10px] font-medium opacity-80">{children}</kbd>;
}

// ------------------------------------------------------------------ copy for AI + notes

/**
 * Under each card: "Copy for AI" puts the card and answer-format instructions on the clipboard, to paste in any AI chat;
 * "Add note" saves your own note (or the AI's answer). A saved note shows up as a collapsible "My note" on the card.
 */
function CardTools({ deck, card, note, onNote }: { deck: Deck; card: QuizCard; note: CardNote | undefined; onNote: (n: CardNote | null) => void }) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(aiContext(deck, card));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setErr("Couldn't copy to the clipboard.");
    }
  };

  const edit = () => {
    setDraft(note?.text ?? "");
    setEditing(true);
    setErr(null);
  };

  const save = async (text: string) => {
    setSaving(true);
    setErr(null);
    try {
      onNote(await api.saveQuizNote(deck.id, card.id, text));
      setEditing(false);
      setOpen(true);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {note && !editing && (
        <Card className="overflow-hidden">
          <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-5 py-3 text-left hover:bg-elevated/60">
            <NotebookPen size={14} className="text-amber" />
            <span className="text-[13px] font-semibold">My note</span>
            <span className="font-mono text-[11px] text-muted">{new Date(note.updatedAt).toLocaleDateString()}</span>
            <ChevronDown size={15} className={`ml-auto text-muted transition ${open ? "rotate-180" : ""}`} />
          </button>
          {open && (
            <div className="flex flex-col gap-3 border-t border-line px-5 py-4">
              <div className="text-[14px] leading-relaxed">
                <Markdown text={note.text} />
              </div>
            </div>
          )}
        </Card>
      )}

      {editing && (
        <Card className="flex flex-col gap-3 border-amber/40 p-5">
          <div className="flex items-center gap-2">
            <NotebookPen size={14} className="text-amber" />
            <SectionLabel>{note ? "Edit note" : "New note"}</SectionLabel>
          </div>
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onPaste={(e) => {
              // Keep the formatting of an AI answer copied from the chat: HTML → Markdown, or fence bare code lines.
              const html = e.clipboardData.getData("text/html");
              const plain = e.clipboardData.getData("text/plain");
              const md = html && /<(pre|code|strong|b|p|li|h\d|table)\b/i.test(html) ? htmlToMarkdown(html) : fencePlainCode(plain);
              if (!md || md === plain) return;
              e.preventDefault();
              const el = e.currentTarget;
              const next = draft.slice(0, el.selectionStart) + md + draft.slice(el.selectionEnd);
              setDraft(next);
              requestAnimationFrame(() => el.setSelectionRange(el.selectionStart + md.length, el.selectionStart + md.length));
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void save(draft);
              if (e.key === "Escape") setEditing(false);
            }}
            placeholder="Write what you want to remember, or paste the AI's answer: code blocks, `code` and **bold** keep their formatting and colors."
            rows={8}
            maxLength={20000}
            className="min-h-[160px] resize-y rounded-lg border border-line bg-canvas px-3 py-2.5 font-sans text-[13.5px] leading-relaxed outline-none placeholder:text-muted focus:border-amber"
          />
          <div className="flex items-center gap-2">
            <span className="text-[11.5px] text-muted">Ctrl+Enter to save · Esc to cancel</span>
            {note && (
              <Button size="sm" variant="ghost" icon={Trash2} className="ml-auto hover:text-red" disabled={saving} onClick={() => void save("")}>
                Delete
              </Button>
            )}
            <Button size="sm" variant="ghost" className={note ? "" : "ml-auto"} onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" icon={Check} loading={saving} disabled={!draft.trim()} onClick={() => void save(draft)}>
              Save note
            </Button>
          </div>
        </Card>
      )}

      {!editing && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button size="sm" variant="ghost" icon={copied ? Check : ClipboardCopy} onClick={() => void copy()} title="Copies the card and how to answer, to paste in any AI chat">
            {copied ? "Copied — paste it in any AI chat" : "Copy for AI"}
          </Button>
          <Button size="sm" variant="ghost" icon={note ? Pencil : NotebookPen} onClick={edit}>
            {note ? "Edit note" : "Add note"}
          </Button>
        </div>
      )}
      {err && <p className="text-center text-sm text-red">{err}</p>}
    </div>
  );
}
