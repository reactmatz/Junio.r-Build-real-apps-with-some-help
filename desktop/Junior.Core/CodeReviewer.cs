using System.Text;
using System.Text.Json.Nodes;
using static Junior.Core.GeminiClient;

namespace Junior.Core;

/// <summary>
/// Module B — AI Tech Lead. Reviews the code the user wrote for a task as if it were a Pull Request,
/// and simulates the CI/CD pipeline by checking each acceptance criterion.
/// </summary>
public sealed class CodeReviewer(AiClient ai)
{
    private sealed record AiComment(string File, int? Line, string Severity, string Message, string? Suggestion);
    private sealed record AiReview(string Status, string Feedback, List<AiComment>? Comments, List<CiCdResult> CiCdResults);

    private const string SystemPrompt = """
        You are a kind, precise tech lead reviewing a junior's PR. Cite file:line and explain why.
        Simulate CI: one test per acceptance criterion plus "Build"; pass/fail only from the given code.
        Failing test output = 1-3 lines like a real runner. APPROVED only if all tests pass and no "error" comments.
        feedback: short Markdown (≤120 words): what's good, then what to change. At most 6 comments.
        """;

    private static readonly JsonObject Schema = Obj(
        ("status", Enum("APPROVED", "CHANGES_REQUESTED"), true),
        ("feedback", Str(), true),
        ("comments", Arr(Obj(
            ("file", Str(), true),
            ("line", Int(), false),
            ("severity", Enum("info", "warning", "error"), true),
            ("message", Str(), true),
            ("suggestion", Str(), false))), false),
        ("ciCdResults", Arr(Obj(
            ("testName", Str(), true),
            ("passed", Bool(), true),
            ("output", Str(), true))), true));

    /// <summary>reviewPullRequest(userCode, taskContext, repoContext) from the spec.</summary>
    public async Task<PullRequestReview> ReviewPullRequestAsync(string userCode, StoryTask task, string repoContext, AiTarget target,
        int number, Action<string>? onWait = null, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(userCode)) throw new HostException("There's no code to review yet. Write the files for this task first.");

        var prompt = new StringBuilder()
            .AppendLine("## Project context").AppendLine(repoContext)
            .AppendLine().AppendLine($"## Task: {task.Title}").AppendLine(task.Description)
            .AppendLine("Concepts: " + string.Join(", ", task.ExpectedConcepts))
            .AppendLine("## Acceptance criteria");
        foreach (var c in task.TestCriteria) prompt.AppendLine("- " + c);
        prompt.AppendLine().AppendLine("## Pull Request code").AppendLine(userCode);

        var r = await ai.GenerateJsonAsync<AiReview>(target, SystemPrompt, prompt.ToString(), Schema, 0.2, 3000, onWait, ct);
        var comments = (r.Comments ?? []).Select(c => new ReviewComment(c.File, c.Line, c.Severity, c.Message, c.Suggestion)).ToList();
        var tests = r.CiCdResults ?? [];
        // The model's verdict must agree with its own checks.
        var approved = r.Status == "APPROVED" && tests.All(t => t.Passed) && comments.All(c => c.Severity != "error");

        return new PullRequestReview
        {
            Id = Guid.NewGuid().ToString("N")[..12],
            TaskId = task.Id,
            Number = number,
            Title = task.Title,
            Status = approved ? ReviewStatus.Approved : ReviewStatus.ChangesRequested,
            Feedback = r.Feedback,
            Comments = comments,
            CiCdResults = tests,
            CreatedAt = DateTimeOffset.UtcNow,
        };
    }

    /// <summary>Compact architecture context for reviews (summary, stack, layers, tree excerpt).</summary>
    public static string RepoContext(RepositoryAnalysis a, bool withTree = true)
    {
        var sb = new StringBuilder().AppendLine($"{a.Owner}/{a.Name}: {a.Summary}").AppendLine("Stack: " + string.Join(", ", a.Stack));
        foreach (var l in a.Architecture) sb.AppendLine($"- {l.Name} ({l.Technology}): {l.Responsibility}");
        if (!withTree) return sb.ToString();
        var tree = a.FileTree.Length > 1500 ? a.FileTree[..1500] + "\n…" : a.FileTree;
        return sb.AppendLine("Original tree:").AppendLine(tree).ToString();
    }

    /// <summary>Concatenates workspace files as "=== path ===" blocks with line numbers, so comments can cite lines.</summary>
    public static string FormatFiles(IEnumerable<(string Path, string Content)> files)
    {
        var sb = new StringBuilder();
        foreach (var (path, content) in files)
        {
            sb.AppendLine($"=== {path} ===");
            var lines = content.Replace("\r\n", "\n").Split('\n');
            for (var i = 0; i < lines.Length; i++)
            {
                if (lines[i].Trim().Length == 0) continue; // keep the real numbering, skip blank lines
                sb.Append(i + 1).Append(": ").AppendLine(lines[i].TrimEnd());
            }
        }
        return sb.ToString();
    }
}
