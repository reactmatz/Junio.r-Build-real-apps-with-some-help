using System.Text;
using System.Text.Json.Nodes;
using static Junior.Core.GeminiClient;

namespace Junior.Core;

/// <summary>
/// Module A — reverse-engineering engine. Reads a repository and asks Gemini for a pedagogical storyboard:
/// milestones of sequential tasks, each with the "why" behind the original architecture.
/// </summary>
public sealed class StoryboardEngine(RepositoryIngestor ingestor, GeminiClient gemini)
{
    private sealed record AiTask(string Title, string Description, string ArchitecturalReasoning, List<string>? FilesToCreate,
        List<string>? ExpectedConcepts, List<string>? TestCriteria, List<string>? SetupCommands, int? EstimatedMinutes);
    private sealed record AiMilestone(string Title, string Goal, List<AiTask> Tasks);
    private sealed record AiAnalysis(string Summary, List<string> Stack, List<ArchitectureLayer> Architecture, List<AiMilestone> Milestones);

    private const string SystemPrompt = """
        You are a principal engineer and an outstanding teacher. You reverse-engineer real repositories into a
        step-by-step rebuild course for a junior developer who will recreate the project from an empty folder.
        Rules:
        - Order tasks so every task only depends on earlier ones; each task is 10–40 minutes of focused work.
        - Group tasks into 3–8 milestones that mirror how a real team would ship the project (setup → data → domain → API → UI → quality/CI).
        - Use the project's real stack, folder names and file paths. Never invent technologies that are not in the repository.
        - architecturalReasoning explains WHY the original authors made this decision, the trade-off, and what would break otherwise.
        - testCriteria are concrete and verifiable by reading the code (e.g. "debit() throws AccountNotFoundError for an unknown id").
        - filesToCreate are paths relative to the repository root.
        - Write in clear, friendly English.
        """;

    private static readonly JsonObject Schema = Obj(
        ("summary", Str("2–3 sentences: what the project does and how it is built"), true),
        ("stack", Arr(Str(), "Main technologies, e.g. React 18, ASP.NET Core 8, PostgreSQL"), true),
        ("architecture", Arr(Obj(
            ("name", Str("Layer or component name"), true),
            ("technology", Str(), true),
            ("responsibility", Str(), true))), true),
        ("milestones", Arr(Obj(
            ("title", Str(), true),
            ("goal", Str("What works at the end of this milestone"), true),
            ("tasks", Arr(Obj(
                ("title", Str(), true),
                ("description", Str("What to build, step by step"), true),
                ("architecturalReasoning", Str("The pedagogical why"), true),
                ("filesToCreate", Arr(Str()), true),
                ("expectedConcepts", Arr(Str()), true),
                ("testCriteria", Arr(Str()), true),
                ("setupCommands", Arr(Str(), "Shell commands needed in this step, if any"), false),
                ("estimatedMinutes", Int(), false))), true))), true));

    /// <summary>analyzeRepository(repoUrl, geminiApiKey) from the spec.</summary>
    public async Task<RepositoryAnalysis> AnalyzeRepositoryAsync(string repoUrl, string geminiApiKey, string model, string? githubToken,
        Action<string, int, int>? progress = null, CancellationToken ct = default)
    {
        const int steps = 5;
        var n = 0;
        var snap = await ingestor.FetchAsync(repoUrl, githubToken, s => progress?.Invoke(s, ++n, steps), ct);

        progress?.Invoke("Generating pedagogical storyboard & tasks", 4, steps);
        var ai = await gemini.GenerateJsonAsync<AiAnalysis>(geminiApiKey, model, SystemPrompt, BuildPrompt(snap), Schema, 0.35, ct);
        if (ai.Milestones is not { Count: > 0 }) throw new HostException("Gemini couldn't build a storyboard for this repository. Try again.");

        progress?.Invoke("Finalizing", 5, steps);
        var milestones = ai.Milestones.Select((m, mi) => new Milestone
        {
            Id = $"m{mi + 1}",
            Title = m.Title.Trim(),
            Goal = m.Goal.Trim(),
            Tasks = [.. m.Tasks.Select((t, ti) => new StoryTask
            {
                Id = $"m{mi + 1}-t{ti + 1}",
                Title = t.Title.Trim(),
                Description = t.Description.Trim(),
                ArchitecturalReasoning = t.ArchitecturalReasoning.Trim(),
                FilesToCreate = t.FilesToCreate ?? [],
                ExpectedConcepts = t.ExpectedConcepts ?? [],
                TestCriteria = t.TestCriteria ?? [],
                SetupCommands = t.SetupCommands ?? [],
                EstimatedMinutes = Math.Clamp(t.EstimatedMinutes ?? 20, 5, 120),
                Status = mi == 0 && ti == 0 ? StoryStatus.Active : StoryStatus.Todo,
            })],
        }).ToList();

        return new RepositoryAnalysis
        {
            Id = $"{snap.Owner}-{snap.Name}-{DateTimeOffset.UtcNow:yyyyMMddHHmmss}".ToLowerInvariant(),
            RepoUrl = $"https://github.com/{snap.Owner}/{snap.Name}",
            Owner = snap.Owner,
            Name = snap.Name,
            DefaultBranch = snap.DefaultBranch,
            Summary = ai.Summary,
            Stack = ai.Stack,
            Architecture = ai.Architecture,
            Milestones = milestones,
            FileCount = snap.Paths.Count,
            FileTree = snap.FileTree,
            Model = model,
            CreatedAt = DateTimeOffset.UtcNow,
        };
    }

    private static string BuildPrompt(RepositorySnapshot s)
    {
        var sb = new StringBuilder();
        sb.AppendLine($"Repository: {s.Owner}/{s.Name} (branch {s.DefaultBranch})");
        if (s.Description.Length > 0) sb.AppendLine($"Description: {s.Description}");
        sb.AppendLine($"Files: {s.Paths.Count}{(s.Truncated ? " (GitHub truncated the tree)" : "")}");
        sb.AppendLine().AppendLine("## File tree").AppendLine("```").Append(s.FileTree).AppendLine("```");
        sb.AppendLine().AppendLine("## Key files");
        foreach (var (path, content) in s.KeyFiles)
            sb.AppendLine($"### {path}").AppendLine("```").AppendLine(content).AppendLine("```");
        sb.AppendLine().AppendLine("Build the rebuild storyboard for this repository following the rules.");
        return sb.ToString();
    }
}
