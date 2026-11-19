# Quiz deck format

The **Quiz** tab studies flashcard decks with spaced repetition. A deck is one JSON file: import it with **Quiz → Import deck (.json)**.

```json
{
  "id": "csharp-linq",
  "title": "C# LINQ",
  "description": "Operators, deferred execution and pitfalls.",
  "tags": ["C#", "LINQ"],
  "cards": [
    {
      "id": "linq-deferred",
      "type": "flip",
      "topic": "Basics",
      "front": "What is deferred execution?",
      "back": "The query only runs when it is enumerated (`foreach`, `ToList`, `Count`…).",
      "explanation": "Optional extra context shown with the answer."
    },
    {
      "id": "linq-select",
      "type": "choice",
      "topic": "Projection",
      "front": "Which operator transforms each element?",
      "options": ["`Where`", "`Select`", "`OrderBy`", "`Any`"],
      "answer": 1,
      "explanation": "`Where` filters; `Select` projects."
    }
  ]
}
```

| Field | Required | Notes |
| --- | --- | --- |
| `title` | yes | Deck name. |
| `id` | recommended | kebab-case. Importing the same id again replaces the deck; cards that keep their `id` keep their progress. |
| `description`, `tags` | no | Shown on the deck card. |
| `cards[].type` | no | `flip` or `choice`. Without it: `choice` when the card has options, else `flip`. |
| `cards[].front` | yes | The question (`question` is accepted too). |
| `cards[].back` | flip | The answer. |
| `cards[].options` | choice | 2 to 6 options. The app shuffles them every time. |
| `cards[].answer` | choice | 0-based index of the right option (its exact text or a letter is accepted too). |
| `cards[].topic` | no | Groups cards; the deck page filters by topic. |
| `cards[].explanation` | no | Shown after answering. |

Text fields support the same small Markdown as lessons: **bold**, `inline code`, fenced code blocks, lists and tables.

## How studying works

- **Review** shows cards that are due, then new ones. **Practice everything** shuffles the whole deck (or topic). **Weak cards** are the ones you have missed and not mastered yet.
- Flip cards: you reveal the answer and grade yourself. Choice cards: the app grades you.
- Leitner boxes: a right answer moves the card up a box and it comes back in 1, 3, 7, 14 and 30 days. A wrong answer sends it back to box 1 and repeats it at the end of the session. Box 4 or higher counts as mastered.
- Only the first answer to a card in a session changes its schedule.
- **Copy for AI** copies the card (question, options, right answer) plus instructions on how to answer (short paragraphs, no lists) to paste in any AI chat.
- **Add note** saves your own note on a card, such as the AI's answer. Next time the card shows up, open it from **My note**. Notes stay on the PC (`quizzes/notes.json`) and survive re-imports and progress resets.

## Generating a deck with any AI

Use **Quiz → Copy AI prompt**, or the longer instruction file [`ai-quiz-instructions.md`](ai-quiz-instructions.md) (pt-BR).
