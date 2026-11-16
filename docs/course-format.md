# Course format (Learn)

The **Learn** tab teaches with text lessons and a code editor, like freeCodeCamp without videos. Every lesson explains one concept in Markdown and gives a small exercise that Junio.r checks automatically.

Courses are plain JSON files. Import a course with **Learn → Import course (.json)**. Imported courses are saved in `%APPDATA%\Junio.r\courses\`; progress for every course lives in `courses\progress.json`. Importing a course with the same `id` again replaces it and keeps your progress.

## Shape

```json
{
  "id": "python-basics",
  "title": "Python basics",
  "description": "Variables to functions.",
  "level": "Beginner",
  "tags": ["Python"],
  "modules": [
    {
      "id": "python-intro",
      "title": "Getting started",
      "summary": "Your first lines of Python.",
      "lessons": [
        {
          "id": "py-print",
          "title": "Printing",
          "content": "Markdown text. Supports **bold**, `code`, lists, ### headings and fenced code blocks.",
          "exercise": {
            "language": "python",
            "instructions": "Print Hello with print().",
            "starter": "# your code\n",
            "solution": "print(\"Hello\")\n",
            "hint": "Text goes in quotes.",
            "checks": [
              { "type": "regex", "pattern": "print\\s*\\(\\s*[\"']Hello[\"']\\s*\\)", "message": "Calls print(\"Hello\")" }
            ]
          }
        }
      ]
    }
  ]
}
```

Only `title`, `modules` and, per lesson, `content` or `exercise` are required. Missing ids are generated from the titles.

## Exercises

| Field | Meaning |
| --- | --- |
| `language` | Editor language: `html`, `css`, `javascript`, `jsx`, `typescript`, `csharp`, `python`, `sql`… |
| `instructions` | What to type (Markdown). |
| `starter` | Code the editor starts with. **Reset** goes back to it. |
| `solution` | Shown with **Show solution**. It must pass every check. |
| `hint` | Shown with **Hint**. |
| `html` | `css` lessons: the HTML the CSS is applied to. `javascript` lessons: the page the script runs on (for DOM exercises). |
| `preview` | `"tailwind"` loads Tailwind in the preview; `"none"` turns the preview off (e.g. code with `import`/`export`). |
| `checks` | 2–5 checks. The lesson is complete when all pass. |

### Checks

| `type` | Fields | Passes when |
| --- | --- | --- |
| `includes` | `value` | the code contains `value` |
| `notIncludes` | `value` | the code does not contain `value` |
| `regex` | `pattern`, `flags` | the JavaScript regex matches the code |
| `js` | `code` | the code returns a truthy value (html, css and javascript only) |

`js` checks run in a sandboxed page after the learner's code, as an async function: `document` is the page, top-level variables and functions of the learner's script are in scope, `logs` is an array with every `console.log` line, and `await` works. Example: `"return typeof sum === 'function' && sum(2, 3) === 5;"`.

For every other language use `includes` and `regex`, with flexible whitespace (`\\s*`) so different correct styles pass.

## Generating a course with any AI

For free AIs with short answers, use the full instruction file [`ai-course-instructions.md`](ai-course-instructions.md) (pt-BR): attach it to the chat and write the topic at the end.

**Learn → Copy AI prompt** copies this prompt. Paste it in any AI chat, write the topic, save the answer as a `.json` file and import it.

```text
Create a complete, up-to-date course as ONE JSON file for the Junio.r learning app.
Topic: <WRITE THE LANGUAGE OR TECHNOLOGY HERE, e.g. "Python from zero to APIs with FastAPI">

Teach with text only (no videos). Each lesson explains one concept with short examples in Markdown, then gives a small exercise the learner types in a code editor to practice that exact syntax. Follow current best practices of the industry. Order lessons from beginner to advanced and cover the language syntax plus the main related tools.

Output ONLY valid JSON (no comments, no text around it) in this exact shape:
{
  "id": "kebab-case-id",
  "title": "Course title",
  "description": "One or two sentences.",
  "level": "Beginner to intermediate",
  "tags": ["tag1", "tag2"],
  "modules": [
    {
      "id": "kebab-case-id",
      "title": "Module title",
      "summary": "What the module covers.",
      "lessons": [
        {
          "id": "kebab-case-id",
          "title": "Lesson title",
          "content": "Markdown: explanation with `inline code`, **bold**, lists, ### headings and fenced code blocks.",
          "exercise": {
            "language": "html | css | javascript | jsx | typescript | csharp | python | sql | ...",
            "instructions": "Exactly what to type, step by step.",
            "starter": "Code the editor starts with.",
            "solution": "A correct answer that passes every check.",
            "hint": "A nudge without giving the answer.",
            "html": "CSS lessons only: the HTML the CSS is applied to.",
            "checks": [
              { "type": "includes", "value": "text that must appear", "message": "What the learner must do" },
              { "type": "notIncludes", "value": "text that must not appear", "message": "..." },
              { "type": "regex", "pattern": "JavaScript regex source", "flags": "i", "message": "..." },
              { "type": "js", "code": "return <boolean expression>;", "message": "..." }
            ]
          }
        }
      ]
    }
  ]
}

Rules for checks:
- Every exercise has 2 to 5 checks and its "solution" passes all of them.
- Prefer "regex" with flexible whitespace (\\s*) so different correct styles pass.
- "js" checks only work for html, css and javascript exercises. They run in a browser page after the learner's code: the HTML is in "document", top-level variables and functions of the learner's script are in scope, and "logs" is an array of everything printed with console.log. Example: "return typeof sum === 'function' && sum(2, 3) === 5;"
- For every other language use "includes" and "regex".
Aim for 8 to 12 modules with 4 to 8 lessons each.
```
