using System.Text.Json.Nodes;
using static Junior.Core.GeminiClient;

namespace Junior.Core;

/// <summary>"Ask AI Mentor": short, Socratic answers grounded in the current task and the original architecture.</summary>
public sealed class MentorService(AiClient ai)
{
    private sealed record AiAnswer(string Answer);

    private const string SystemPrompt = """
        Patient senior mentor for a junior rebuilding a project. ≤150 words of Markdown: the concept, the why,
        the relevant file, a tiny example if useful. Guide; don't hand over the full solution. Reply in the question's language.
        """;

    private static readonly JsonObject Schema = Obj(("answer", Str(), true));

    public async Task<string> AskAsync(string question, RepositoryAnalysis project, StoryTask? task, AiTarget target, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(question)) throw new HostException("Type a question first.");
        var context = CodeReviewer.RepoContext(project, withTree: false);
        var prompt = task is null
            ? $"## Project\n{context}\n\n## Question\n{question}"
            : $"## Project\n{context}\n\n## Current task: {task.Title}\n{task.Description}\nWhy: {task.ArchitecturalReasoning}\nConcepts: {string.Join(", ", task.ExpectedConcepts)}\n\n## Question\n{question}";
        var r = await ai.GenerateJsonAsync<AiAnswer>(target, SystemPrompt, prompt, Schema, 0.5, 900, ct: ct);
        return r.Answer;
    }
}

/// <summary>
/// "Explain more" on a quiz card: a longer, deeper explanation of the concept behind the question (the why, how it works
/// underneath, a small example, common confusions). Answers are cached per card, so reopening one costs no quota.
/// </summary>
public sealed class QuizExplainer(AiClient ai, QuizStore store)
{
    private sealed record AiAnswer(string Answer);

    private const string SystemPrompt = """
        You are a senior engineer and patient teacher. A student just answered a flashcard and wants to understand the
        topic in depth, not just memorize it. Write 200–400 words of Markdown:
        - Start with the direct answer and WHY it is right (and, for multiple choice, why each tempting wrong option is wrong).
        - Then explain how it works underneath: the mechanism, the rules, the details people usually skip
          (e.g. for an event loop question: what exactly is a microtask vs a macrotask, which APIs go in each queue).
        - A tiny code example when it helps, in a fenced code block.
        - One "common mistake" or "in practice" note.
        Use only: paragraphs, ### headings, - lists, **bold**, `inline code`, fenced code blocks. No links, no tables.
        Be accurate and current. Reply in the language the card is written in.
        """;

    private const string FollowUpPrompt = """
        You are a senior engineer and patient teacher. The student read your explanation of a flashcard and asked a
        follow-up question. Answer it directly in at most 250 words of Markdown (paragraphs, - lists, **bold**,
        `inline code`, fenced code blocks; no links or tables). Reply in the language of the question.
        """;

    private static readonly JsonObject Schema = Obj(("answer", Str(), true));

    public async Task<string> ExplainAsync(string deckId, string cardId, AiTarget target, bool refresh, CancellationToken ct = default)
    {
        if (!refresh && store.Explanation(deckId, cardId) is { Length: > 0 } cached) return cached;
        var (deck, card) = Find(deckId, cardId);
        var r = await ai.GenerateJsonAsync<AiAnswer>(target, SystemPrompt, CardText(deck, card), Schema, 0.4, 2000, ct: ct);
        store.SaveExplanation(deckId, cardId, r.Answer);
        return r.Answer;
    }

    public async Task<string> FollowUpAsync(string deckId, string cardId, string question, AiTarget target, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(question)) throw new HostException("Type a question first.");
        if (question.Length > 1000) throw new HostException("Keep the question under 1000 characters.");
        var (deck, card) = Find(deckId, cardId);
        var prompt = $"{CardText(deck, card)}\n\n## Explanation the student already read\n{store.Explanation(deckId, cardId) ?? "(none)"}\n\n## Follow-up question\n{question.Trim()}";
        var r = await ai.GenerateJsonAsync<AiAnswer>(target, FollowUpPrompt, prompt, Schema, 0.4, 1500, ct: ct);
        return r.Answer;
    }

    private (Deck, QuizCard) Find(string deckId, string cardId)
    {
        var deck = store.Get(deckId);
        var card = deck.Cards.FirstOrDefault(c => c.Id == cardId) ?? throw new HostException("Card not found.");
        return (deck, card);
    }

    private static string CardText(Deck deck, QuizCard c)
    {
        var sb = new System.Text.StringBuilder();
        sb.AppendLine($"## Deck: {deck.Title}");
        if (c.Topic.Length > 0) sb.AppendLine($"Topic: {c.Topic}");
        sb.AppendLine().AppendLine("## Question").AppendLine(c.Front);
        if (c.Type == "choice")
        {
            sb.AppendLine().AppendLine("## Options");
            for (var i = 0; i < c.Options.Count; i++) sb.AppendLine($"- {c.Options[i]}{(i == c.Answer ? "   ← correct" : "")}");
        }
        else sb.AppendLine().AppendLine("## Answer").AppendLine(c.Back);
        if (c.Explanation.Length > 0) sb.AppendLine().AppendLine("## Short explanation on the card").AppendLine(c.Explanation);
        return sb.ToString();
    }
}
