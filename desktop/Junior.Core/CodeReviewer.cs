using System.Text;
using System.Text.Json.Nodes;
using static Junior.Core.GeminiClient;

namespace Junior.Core;

/// <summary>
/// Module B — AI Tech Lead. Reviews the code the user wrote for a task as if it were a Pull Request,
/// and simulates the CI/CD pipeline by checking each acceptance criterion.
/// </summary>
public sealed class CodeReviewer(GeminiClient gemini)
{
    private sealed record AiComment(string File, int? Line, string Severity, string Message, string? Suggestion);
    private sealed record AiReview(string Status, string Feedback, List<AiComment>? Comments, List<CiCdResult> CiCdResults);

    private const string SystemPrompt = """
        You are a senior tech lead reviewing a junior developer's Pull Request in a real team.
        Be precise, kind and concrete. Point at file and line. Explain the WHY.
        Simulate the CI/CD pipeline: produce one test per acceptance criterion plus "Lint" and "Build",
        and decide pass/fail strictly from the code you are given (never assume code that isn't there).
        For a failing test, `output` looks like real test-runner output (assertion + the reason).
        status is APPROVED only when every test passes and there is no comment with severity "error".
        `feedback` is short Markdown: start with one sentence on what is good, then what to change.
        """;

    private static readonly JsonObject Schema = Obj(
        ("status", Enum("APPROVED", "CHANGES_REQUESTED"), true),
        ("feedback", Str("Markdown summary of the review"), true),
        ("comments", Arr(Obj(
            ("file", Str(), true),
            ("line", Int("1-based line, if it applies"), false),
            ("severity", Enum("info", "warning", "error"), true),
            ("message", Str(), true),
            ("suggestion", Str("Replacement code, if useful"), false))), false),
        ("ciCdResults", Arr(Obj(
            ("testName", Str(), true),
            ("passed", Bool(), true),
            ("output", Str("Runner output (1–6 lines)"), true))), true));

    /// <summary>reviewPullRequest(userCode, taskContext, repoContext) from the spec.</summary>
    public async Task<PullRequestReview> ReviewPullRequestAsync(string userCode, StoryTask task, string repoContext, string apiKey, string model,
        int number, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(userCode)) throw new HostException("There's no code to review yet. Write the files for this task first.");

        var prompt = new StringBuilder()
            .AppendLine("## Project context").AppendLine(repoContext)
            .AppendLine().AppendLine($"## Task: {task.Title}").AppendLine(task.Description)
            .AppendLine().AppendLine("Why (original architecture): " + task.ArchitecturalReasoning)
            .AppendLine().AppendLine("Expected concepts: " + string.Join(", ", task.ExpectedConcepts))
            .AppendLine().AppendLine("## Acceptance criteria (one CI test each)");
        foreach (var c in task.TestCriteria) prompt.AppendLine("- " + c);
        prompt.AppendLine().AppendLine("## Pull Request code").AppendLine(userCode);

        var ai = await gemini.GenerateJsonAsync<AiReview>(apiKey, model, SystemPrompt, prompt.ToString(), Schema, 0.2, ct);
        var comments = (ai.Comments ?? []).Select(c => new ReviewComment(c.File, c.Line, c.Severity, c.Message, c.Suggestion)).ToList();
        var tests = ai.CiCdResults ?? [];
        // The model's verdict must agree with its own checks.
        var approved = ai.Status == "APPROVED" && tests.All(t => t.Passed) && comments.All(c => c.Severity != "error");

        return new PullRequestReview
        {
            Id = Guid.NewGuid().ToString("N")[..12],
            TaskId = task.Id,
            Number = number,
            Title = task.Title,
            Status = approved ? ReviewStatus.Approved : ReviewStatus.ChangesRequested,
            Feedback = ai.Feedback,
            Comments = comments,
            CiCdResults = tests,
            CreatedAt = DateTimeOffset.UtcNow,
        };
    }

    /// <summary>Compact architecture context for reviews (summary, stack, layers, tree excerpt).</summary>
    public static string RepoContext(RepositoryAnalysis a)
    {
        var sb = new StringBuilder().AppendLine($"{a.Owner}/{a.Name}: {a.Summary}").AppendLine("Stack: " + string.Join(", ", a.Stack));
        foreach (var l in a.Architecture) sb.AppendLine($"- {l.Name} ({l.Technology}): {l.Responsibility}");
        var tree = a.FileTree.Length > 6000 ? a.FileTree[..6000] + "\n…" : a.FileTree;
        return sb.AppendLine("Original file tree:").AppendLine(tree).ToString();
    }

    /// <summary>Concatenates workspace files as "=== path ===" blocks with line numbers, so comments can cite lines.</summary>
    public static string FormatFiles(IEnumerable<(string Path, string Content)> files)
    {
        var sb = new StringBuilder();
        foreach (var (path, content) in files)
        {
            sb.AppendLine($"=== {path} ===");
            var lines = content.Replace("\r\n", "\n").Split('\n');
            for (var i = 0; i < lines.Length; i++) sb.Append((i + 1).ToString().PadLeft(4)).Append(" | ").AppendLine(lines[i]);
        }
        return sb.ToString();
    }
}
