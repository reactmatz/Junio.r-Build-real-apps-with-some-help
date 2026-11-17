// Quiz decks (flashcards). Mirrors desktop/Junior.Core/Quizzes.cs — see docs/quiz-format.md.

export interface QuizCard {
  id: string;
  type: "flip" | "choice";
  topic: string;
  front: string;
  back: string; // flip: the answer
  options: string[]; // choice
  answer: number; // choice: index of the right option
  explanation: string;
}

export interface Deck {
  id: string;
  title: string;
  description: string;
  tags: string[];
  cards: QuizCard[];
}

export interface DeckSummary {
  id: string;
  title: string;
  description: string;
  tags: string[];
  cards: number;
  importedAt: string;
}

/** Review state of one card. A card without state is new. */
export interface CardState {
  box: number; // Leitner box 1..5
  due: string; // ISO date
  right: number;
  wrong: number;
}

export type DeckProgress = Record<string, CardState>;

// ------------------------------------------------------------------ spaced repetition (Leitner boxes)

/** Days until a card comes back after a right answer puts it in box 1..5. */
export const INTERVAL_DAYS = [0, 1, 3, 7, 14, 30];
export const MASTERED_BOX = 4;
const DAY = 24 * 60 * 60 * 1000;

/** Right: one box up and a longer wait. Wrong: back to box 1, due again today. */
export function review(state: CardState | undefined, right: boolean, now = Date.now()): { box: number; due: string } {
  if (!right) return { box: 1, due: new Date(now).toISOString() };
  const box = Math.min(5, (state?.box ?? 0) + 1);
  return { box, due: new Date(now + INTERVAL_DAYS[box] * DAY).toISOString() };
}

export const isDue = (s: CardState | undefined, now = Date.now()) => !s || new Date(s.due).getTime() <= now;

export interface DeckStats {
  total: number;
  fresh: number; // never answered
  due: number; // answered before and due again
  mastered: number;
  next: number | null; // when the next card becomes due, if nothing is due now
}

export function stats(cardIds: string[], p: DeckProgress | undefined, now = Date.now()): DeckStats {
  let fresh = 0;
  let due = 0;
  let mastered = 0;
  let next: number | null = null;
  for (const id of cardIds) {
    const s = p?.[id];
    if (!s) {
      fresh++;
      continue;
    }
    if (s.box >= MASTERED_BOX) mastered++;
    const at = new Date(s.due).getTime();
    if (at <= now) due++;
    else if (next === null || at < next) next = at;
  }
  return { total: cardIds.length, fresh, due, mastered, next };
}

export function shuffle<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export type Mode = "review" | "all" | "missed";

/** Cards for a session. review: due first (most overdue), then new ones. missed: cards you got wrong more than right. */
export function pick(cards: QuizCard[], p: DeckProgress | undefined, mode: Mode, limit: number, now = Date.now()): QuizCard[] {
  if (mode === "all") return shuffle(cards).slice(0, limit);
  if (mode === "missed") return shuffle(cards.filter((c) => (p?.[c.id]?.wrong ?? 0) > 0 && (p?.[c.id]?.box ?? 0) < MASTERED_BOX)).slice(0, limit);
  const seen = cards.filter((c) => p?.[c.id] && isDue(p[c.id], now)).sort((a, b) => new Date(p![a.id].due).getTime() - new Date(p![b.id].due).getTime());
  const fresh = cards.filter((c) => !p?.[c.id]);
  return [...seen, ...fresh].slice(0, limit);
}

export function when(at: number, now = Date.now()): string {
  const diff = at - now;
  if (diff <= 0) return "now";
  const days = Math.round(diff / DAY);
  if (days >= 1) return days === 1 ? "tomorrow" : `in ${days} days`;
  const hours = Math.max(1, Math.round(diff / (60 * 60 * 1000)));
  return `in ${hours} h`;
}

// ------------------------------------------------------------------ prompt for any AI

export const QUIZ_PROMPT = `Create a quiz deck as ONE JSON file for the Junio.r app (Quiz tab: flashcards with spaced repetition).

Answer with a single valid JSON object only: no comments, no text before or after.

{
  "id": "kebab-case-id",
  "title": "Deck title",
  "description": "One or two sentences.",
  "tags": ["C#", "LINQ"],
  "cards": [
    {
      "id": "unique-kebab-id",
      "type": "flip",
      "topic": "Short topic name, used as a filter",
      "front": "The question. One fact per card.",
      "back": "The short answer.",
      "explanation": "Optional: one or two sentences of context."
    },
    {
      "id": "another-unique-id",
      "type": "choice",
      "topic": "Short topic name",
      "front": "The question?",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "answer": 1,
      "explanation": "Why the right option is right (and the tempting one is wrong)."
    }
  ]
}

Rules:
- "type" is "flip" (front/back flashcard) or "choice" (2 to 6 options; "answer" is the 0-based index of the right one).
- Mix both types: about half and half. The app shuffles the options, so never write "all of the above", "none of the above" or "A and B".
- One idea per card. Short fronts. Backs of one to three lines. Wrong options must be plausible.
- Use 6 to 12 topics so the user can study one at a time.
- Text supports **bold**, \`inline code\` and fenced code blocks (three backticks, on their own lines). No links, images or HTML.
- Inside JSON strings: a line break is \\n, a quote is \\", a backslash is \\\\.
- Every "id" is unique, lowercase kebab-case.
- Write the deck in the language of the request. Use current versions of the technology.

Topic: <WRITE THE TOPIC HERE, e.g. "C# LINQ operators", "JavaScript async", "SQL joins", and how many cards>`;
