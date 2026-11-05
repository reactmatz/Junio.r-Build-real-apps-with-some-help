using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using static Junior.Core.GeminiClient;

namespace Junior.Core;

/// <summary>
/// Module A — reverse-engineering engine. Instead of one huge request, the storyboard is built as a chain of
/// small, focused requests ("chats"):
///   1. Outline   — whole-repo context → summary, stack, layers, milestones with task titles (small answer).
///   2. Milestone — one request per milestone, with only the files relevant to it → fully detailed tasks.
/// <see cref="AiClient"/> pauses between requests and backs off when the model is busy. Each finished step is
/// checkpointed to disk, so a failure (quota, network) resumes where it stopped instead of paying again.
/// </summary>
public sealed class StoryboardEngine(RepositoryIngestor ingestor, AiClient ai, string cacheDir)
{
    // ---------------------------------------------------------------- AI shapes

    private sealed record OutlineTask(string Title, List<string>? Files);
    private sealed record OutlineMilestone(string Title, string Goal, List<OutlineTask> Tasks);
    private sealed record Outline(string Summary, List<string> Stack, List<ArchitectureLayer> Architecture, List<OutlineMilestone> Milestones);

    private sealed record AiTask(string Title, string Description, string ArchitecturalReasoning, List<string>? FilesToCreate,
        List<string>? ExpectedConcepts, List<string>? TestCriteria, List<string>? SetupCommands, int? EstimatedMinutes);
    private sealed record AiMilestoneDetail(List<AiTask> Tasks);

    private sealed record Checkpoint(string Repo, string Branch, DateTimeOffset At, Outline Outline, Dictionary<int, List<AiTask>> Details);

    // ---------------------------------------------------------------- prompts (short on purpose: paid on every call)

    private const string OutlinePrompt = """
        Plan a rebuild course for a junior dev recreating this repo from an empty folder.
        - 3-6 milestones in the order a team would ship (setup → data → domain → API → UI → CI); 2-5 tasks each, dependency order.
        - Each task: a short title and the repo paths it creates.
        - Use the real stack and paths; invent nothing. Be concise.
        """;

    private const string DetailPrompt = """
        Write the tasks of ONE milestone of a rebuild course for a junior dev. Keep the given task order and titles.
        - description ≤60 words: what to build.
        - architecturalReasoning ≤60 words: why the authors did it this way and the trade-off.
        - testCriteria: 2-4 concrete checks verifiable from code. setupCommands only if needed.
        - estimatedMinutes 10-40. Use the real stack and paths. Plain, friendly English.
        """;

    private static readonly JsonObject OutlineSchema = Obj(
        ("summary", Str(), true),
        ("stack", Arr(Str()), true),
        ("architecture", Arr(Obj(("name", Str(), true), ("technology", Str(), true), ("responsibility", Str(), true))), true),
        ("milestones", Arr(Obj(
            ("title", Str(), true),
            ("goal", Str(), true),
            ("tasks", Arr(Obj(("title", Str(), true), ("files", Arr(Str()), true))), true))), true));

    private static readonly JsonObject DetailSchema = Obj(
        ("tasks", Arr(Obj(
            ("title", Str(), true),
            ("description", Str(), true),
            ("architecturalReasoning", Str(), true),
            ("filesToCreate", Arr(Str()), true),
            ("expectedConcepts", Arr(Str()), true),
            ("testCriteria", Arr(Str()), true),
            ("setupCommands", Arr(Str()), false),
            ("estimatedMinutes", Int(), false))), true));

    private const int DetailContextChars = 12_000;

    /// <summary>analyzeRepository(repoUrl, apiKey) from the spec. <paramref name="progress"/> gets (step, done, total).</summary>
    public async Task<RepositoryAnalysis> AnalyzeRepositoryAsync(string repoUrl, AiTarget target, string? githubToken,
        Action<string, int, int>? progress = null, CancellationToken ct = default)
    {
        var total = 10; // 3 GitHub steps + outline + ~5 milestones + finalize; corrected once the outline is known
        var done = 0;
        void Step(string s) => progress?.Invoke(s, ++done, total);
        void Wait(string s) => progress?.Invoke(s, done, total);

        var snap = await ingestor.FetchAsync(repoUrl, githubToken, Step, ct);
        var cachePath = Path.Combine(cacheDir, $"{snap.Owner}-{snap.Name}.json".ToLowerInvariant());
        var cp = LoadCheckpoint(cachePath, snap);

        // 1 — outline
        Step(cp is null ? "Outlining architecture" : "Outline restored from last attempt");
        if (cp is null)
        {
            var outline = await ai.GenerateJsonAsync<Outline>(target, OutlinePrompt, RepoPrompt(snap), OutlineSchema, 0.3, 6_000, Wait, ct);
            if (outline.Milestones is not { Count: > 0 } || outline.Milestones.Any(m => m.Tasks is not { Count: > 0 }))
                throw new HostException("The AI couldn't outline this repository. Try again.");
            cp = new Checkpoint($"{snap.Owner}/{snap.Name}", snap.DefaultBranch, DateTimeOffset.UtcNow, outline, []);
            SaveCheckpoint(cachePath, cp);
        }
        var o = cp.Outline;
        total = 4 + o.Milestones.Count + 1;

        // 2 — one request per milestone
        for (var i = 0; i < o.Milestones.Count; i++)
        {
            var m = o.Milestones[i];
            Step($"Milestone {i + 1}/{o.Milestones.Count} · {m.Title}");
            if (cp.Details.ContainsKey(i)) continue;
            var detail = await ai.GenerateJsonAsync<AiMilestoneDetail>(target, DetailPrompt, MilestonePrompt(snap, o, i), DetailSchema, 0.3, 6_000, Wait, ct);
            if (detail.Tasks is not { Count: > 0 }) throw new HostException($"The AI returned no tasks for “{m.Title}”. Try again — finished milestones are kept.");
            cp.Details[i] = detail.Tasks;
            SaveCheckpoint(cachePath, cp);
        }

        // 3 — assemble
        Step("Finalizing");
        var milestones = o.Milestones.Select((m, mi) => new Milestone
        {
            Id = $"m{mi + 1}",
            Title = m.Title.Trim(),
            Goal = m.Goal.Trim(),
            Tasks = [.. cp.Details[mi].Select((t, ti) => new StoryTask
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

        TryDelete(cachePath);
        return new RepositoryAnalysis
        {
            Id = $"{snap.Owner}-{snap.Name}-{DateTimeOffset.UtcNow:yyyyMMddHHmmss}".ToLowerInvariant(),
            RepoUrl = $"https://github.com/{snap.Owner}/{snap.Name}",
            Owner = snap.Owner,
            Name = snap.Name,
            DefaultBranch = snap.DefaultBranch,
            Summary = o.Summary,
            Stack = o.Stack,
            Architecture = o.Architecture,
            Milestones = milestones,
            FileCount = snap.Paths.Count,
            FileTree = snap.FileTree,
            Model = target.Model,
            CreatedAt = DateTimeOffset.UtcNow,
        };
    }

    // ---------------------------------------------------------------- prompts

    private static string RepoPrompt(RepositorySnapshot s)
    {
        var sb = new StringBuilder();
        sb.AppendLine($"Repository: {s.Owner}/{s.Name} (branch {s.DefaultBranch})");
        if (s.Description.Length > 0) sb.AppendLine($"Description: {s.Description}");
        sb.AppendLine($"Files: {s.Paths.Count}{(s.Truncated ? " (tree truncated)" : "")}");
        sb.AppendLine("## Tree").Append(s.FileTree);
        foreach (var (path, content) in s.KeyFiles) sb.AppendLine($"## {path}").Append(content);
        return sb.ToString();
    }

    /// <summary>Small context for one milestone: the plan, this milestone's tasks and only the related files.</summary>
    private static string MilestonePrompt(RepositorySnapshot s, Outline o, int index)
    {
        var m = o.Milestones[index];
        var sb = new StringBuilder();
        sb.AppendLine($"Repo {s.Owner}/{s.Name}: {o.Summary}");
        sb.AppendLine("Stack: " + string.Join(", ", o.Stack));
        foreach (var l in o.Architecture) sb.AppendLine($"- {l.Name} ({l.Technology}): {l.Responsibility}");
        sb.AppendLine("## Course plan");
        for (var i = 0; i < o.Milestones.Count; i++)
            sb.AppendLine($"{i + 1}. {o.Milestones[i].Title}{(i == index ? "  ← write this one" : "")}");
        sb.AppendLine($"## Milestone {index + 1}: {m.Title} — {m.Goal}");
        foreach (var t in m.Tasks) sb.AppendLine($"- {t.Title} [{string.Join(", ", t.Files ?? [])}]");

        // Related key files: exact paths first, then files sharing a folder with the task paths, then manifests.
        var wanted = m.Tasks.SelectMany(t => t.Files ?? []).Select(f => f.Trim('/')).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var dirs = wanted.Select(f => f.Contains('/') ? f[..f.LastIndexOf('/')] : "").Where(d => d.Length > 0).ToHashSet(StringComparer.OrdinalIgnoreCase);
        int Rank((string Path, string Content) f) =>
            wanted.Contains(f.Path) ? 0 : dirs.Any(d => f.Path.StartsWith(d + "/", StringComparison.OrdinalIgnoreCase)) ? 1 : f.Path.Contains('/') ? 3 : 2;
        var used = 0;
        foreach (var f in s.KeyFiles.Where(f => Rank(f) < 3).OrderBy(Rank))
        {
            if (used + f.Content.Length > DetailContextChars) continue;
            sb.AppendLine($"## {f.Path}").Append(f.Content);
            used += f.Content.Length;
        }
        return sb.ToString();
    }

    // ---------------------------------------------------------------- checkpoints

    private static Checkpoint? LoadCheckpoint(string path, RepositorySnapshot s)
    {
        try
        {
            if (!File.Exists(path)) return null;
            var cp = JsonSerializer.Deserialize<Checkpoint>(File.ReadAllText(path), Json.Options);
            var fresh = cp is not null && DateTimeOffset.UtcNow - cp.At < TimeSpan.FromHours(48)
                && cp.Repo.Equals($"{s.Owner}/{s.Name}", StringComparison.OrdinalIgnoreCase) && cp.Branch == s.DefaultBranch;
            return fresh ? cp! with { Details = cp!.Details ?? [] } : null;
        }
        catch (Exception ex) when (ex is JsonException or IOException)
        {
            return null;
        }
    }

    private static void SaveCheckpoint(string path, Checkpoint cp)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllText(path, JsonSerializer.Serialize(cp, Json.Options));
        }
        catch (IOException)
        {
            // best effort: the analysis still works without resume
        }
    }

    private static void TryDelete(string path)
    {
        try { File.Delete(path); } catch (IOException) { }
    }
}
