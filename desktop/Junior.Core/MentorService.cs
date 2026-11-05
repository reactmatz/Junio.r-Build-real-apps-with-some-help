using System.Text.Json.Nodes;
using static Junior.Core.GeminiClient;

namespace Junior.Core;

/// <summary>"Ask AI Mentor": short, Socratic answers grounded in the current task and the original architecture.</summary>
public sealed class MentorService(GeminiClient gemini)
{
    private sealed record AiAnswer(string Answer);

    private const string SystemPrompt = """
        You are a patient senior engineer mentoring a junior developer who is rebuilding an existing project step by step.
        Answer in at most ~180 words of Markdown. Explain the concept and the WHY, point to the relevant file,
        and give a tiny example when useful. Don't write the whole solution for the task; guide them to it.
        Reply in the same language as the question.
        """;

    private static readonly JsonObject Schema = Obj(("answer", Str("Markdown answer"), true));

    public async Task<string> AskAsync(string question, RepositoryAnalysis project, StoryTask? task, string apiKey, string model, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(question)) throw new HostException("Type a question first.");
        var context = CodeReviewer.RepoContext(project);
        var prompt = task is null
            ? $"## Project\n{context}\n\n## Question\n{question}"
            : $"## Project\n{context}\n\n## Current task: {task.Title}\n{task.Description}\nWhy: {task.ArchitecturalReasoning}\nConcepts: {string.Join(", ", task.ExpectedConcepts)}\n\n## Question\n{question}";
        var ai = await gemini.GenerateJsonAsync<AiAnswer>(apiKey, model, SystemPrompt, prompt, Schema, 0.5, ct);
        return ai.Answer;
    }
}
