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
