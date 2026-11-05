using System.Text;
using System.Text.Json.Nodes;
using static Junior.Core.GeminiClient;

namespace Junior.Core;

/// <summary>
/// Module A — reverse-engineering engine. Reads a repository and asks Gemini for a pedagogical storyboard:
/// milestones of sequential tasks, each with the "why" behind the original architecture.
/// </summary>
public sealed class StoryboardEngine(RepositoryIngestor ingestor, AiClient ai)
{
    private sealed record AiTask(string Title, string Description, string ArchitecturalReasoning, List<string>? FilesToCreate,
        List<string>? ExpectedConcepts, List<string>? TestCriteria, List<string>? SetupCommands, int? EstimatedMinutes);
    private sealed record AiMilestone(string Title, string Goal, List<AiTask> Tasks);
    private sealed record AiAnalysis(string Summary, List<string> Stack, List<ArchitectureLayer> Architecture, List<AiMilestone> Milestones);

    // Kept short on purpose: every token here is paid on every analysis.
    private const string SystemPrompt = """
        Turn the repository into a rebuild course for a junior dev starting from an empty folder.
        - 3-6 milestones (setup → data → domain → API → UI → CI), 2-5 tasks each, in dependency order, 10-40 min per task.
        - Use the repo's real stack and paths; invent nothing.
        - architecturalReasoning: why the authors chose this and the trade-off (≤60 words).
        - description ≤60 words. testCriteria: 2-4 concrete checks verifiable from code.
        - Plain, friendly English. Be concise.
        """;

    private static readonly JsonObject Schema = Obj(
        ("summary", Str(), true),
        ("stack", Arr(Str()), true),
        ("architecture", Arr(Obj(("name", Str(), true), ("technology", Str(), true), ("responsibility", Str(), true))), true),
        ("milestones", Arr(Obj(
            ("title", Str(), true),
            ("goal", Str(), true),
            ("tasks", Arr(Obj(
                ("title", Str(), true),
                ("description", Str(), true),
                ("architecturalReasoning", Str(), true),
                ("filesToCreate", Arr(Str()), true),
                ("expectedConcepts", Arr(Str()), true),
                ("testCriteria", Arr(Str()), true),
                ("setupCommands", Arr(Str()), false),
                ("estimatedMinutes", Int(), false))), true))), true));

    /// <summary>analyzeRepository(repoUrl, geminiApiKey) from the spec.</summary>
    public async Task<RepositoryAnalysis> AnalyzeRepositoryAsync(string repoUrl, AiTarget target, string? githubToken,
        Action<string, int, int>? progress = null, CancellationToken ct = default)
    {
        const int steps = 5;
        var n = 0;
        var snap = await ingestor.FetchAsync(repoUrl, githubToken, s => progress?.Invoke(s, ++n, steps), ct);

        progress?.Invoke("Generating pedagogical storyboard & tasks", 4, steps);
        var result = await ai.GenerateJsonAsync<AiAnalysis>(target, SystemPrompt, BuildPrompt(snap), Schema, 0.3, 12_000, ct);
        if (result.Milestones is not { Count: > 0 }) throw new HostException("The AI couldn't build a storyboard for this repository. Try again.");

        progress?.Invoke("Finalizing", 5, steps);
        var milestones = result.Milestones.Select((m, mi) => new Milestone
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
            Summary = result.Summary,
            Stack = result.Stack,
            Architecture = result.Architecture,
            Milestones = milestones,
            FileCount = snap.Paths.Count,
            FileTree = snap.FileTree,
            Model = target.Model,
            CreatedAt = DateTimeOffset.UtcNow,
        };
    }

    private static string BuildPrompt(RepositorySnapshot s)
    {
        var sb = new StringBuilder();
        sb.AppendLine($"Repository: {s.Owner}/{s.Name} (branch {s.DefaultBranch})");
        if (s.Description.Length > 0) sb.AppendLine($"Description: {s.Description}");
        sb.AppendLine($"Files: {s.Paths.Count}{(s.Truncated ? " (GitHub truncated the tree)" : "")}");
        sb.AppendLine("## Tree").Append(s.FileTree);
        foreach (var (path, content) in s.KeyFiles) sb.AppendLine($"## {path}").Append(content);
        return sb.ToString();
    }
}
