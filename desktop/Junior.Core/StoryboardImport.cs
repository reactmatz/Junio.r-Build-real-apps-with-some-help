using System.Text.Json;
using System.Text.RegularExpressions;

namespace Junior.Core;

/// <summary>
/// Imports a storyboard written elsewhere (e.g. generated in a Claude chat) so no AI quota is spent on Module A.
/// Format: docs/storyboard-format.md. Lenient: ids and statuses are assigned here, optional fields get defaults.
/// </summary>
public static partial class StoryboardImport
{
    private sealed record InTask(string? Title, string? Description, string? ArchitecturalReasoning, List<string>? FilesToCreate,
        List<string>? ExpectedConcepts, List<string>? TestCriteria, List<string>? SetupCommands, int? EstimatedMinutes);
    private sealed record InMilestone(string? Title, string? Goal, List<InTask>? Tasks);
    private sealed record InStoryboard(string? Name, string? RepoUrl, string? Summary, List<string>? Stack,
        List<ArchitectureLayer>? Architecture, List<InMilestone>? Milestones, string? FileTree);

    public static RepositoryAnalysis Parse(string json)
    {
        if (string.IsNullOrWhiteSpace(json)) throw new HostException("The file is empty.");
        json = json.Trim();
        var fence = FenceRegex().Match(json); // tolerate a pasted ```json block
        if (fence.Success) json = fence.Groups[1].Value;

        InStoryboard s;
        try
        {
            s = JsonSerializer.Deserialize<InStoryboard>(json, new JsonSerializerOptions(Json.Options)
            {
                ReadCommentHandling = JsonCommentHandling.Skip,
                AllowTrailingCommas = true,
            }) ?? throw new JsonException("null");
        }
        catch (JsonException ex)
        {
            throw new HostException($"This isn't a valid storyboard JSON ({ex.Message.Split('.')[0]}). See docs/storyboard-format.md.", ex);
        }

        var milestones = (s.Milestones ?? []).Where(m => m.Tasks is { Count: > 0 }).ToList();
        if (milestones.Count == 0) throw new HostException("The storyboard has no milestones with tasks.");

        string owner = "local", name = s.Name?.Trim() ?? "", repoUrl = s.RepoUrl?.Trim() ?? "";
        if (repoUrl.Length > 0)
        {
            try
            {
                (owner, var repo) = RepositoryIngestor.Parse(repoUrl);
                if (name.Length == 0) name = repo;
                repoUrl = $"https://github.com/{owner}/{repo}";
            }
            catch (HostException)
            {
                repoUrl = "";
            }
        }
        if (name.Length == 0) name = "imported-project";

        var built = milestones.Select((m, mi) => new Milestone
        {
            Id = $"m{mi + 1}",
            Title = m.Title?.Trim() is { Length: > 0 } t ? t : $"Milestone {mi + 1}",
            Goal = m.Goal?.Trim() ?? "",
            Tasks = [.. m.Tasks!.Select((t, ti) => new StoryTask
            {
                Id = $"m{mi + 1}-t{ti + 1}",
                Title = t.Title?.Trim() is { Length: > 0 } x ? x : $"Task {ti + 1}",
                Description = t.Description?.Trim() ?? "",
                ArchitecturalReasoning = t.ArchitecturalReasoning?.Trim() ?? "",
                FilesToCreate = t.FilesToCreate ?? [],
                ExpectedConcepts = t.ExpectedConcepts ?? [],
                TestCriteria = t.TestCriteria ?? [],
                SetupCommands = t.SetupCommands ?? [],
                EstimatedMinutes = Math.Clamp(t.EstimatedMinutes ?? 20, 5, 120),
                Status = mi == 0 && ti == 0 ? StoryStatus.Active : StoryStatus.Todo,
            })],
        }).ToList();

        var slug = SlugRegex().Replace($"{owner}-{name}".ToLowerInvariant(), "-").Trim('-');
        return new RepositoryAnalysis
        {
            Id = $"{slug}-{DateTimeOffset.UtcNow:yyyyMMddHHmmss}",
            RepoUrl = repoUrl,
            Owner = owner,
            Name = name,
            DefaultBranch = "main",
            Summary = s.Summary?.Trim() ?? "",
            Stack = s.Stack ?? [],
            Architecture = s.Architecture ?? [],
            Milestones = built,
            FileCount = 0,
            FileTree = s.FileTree ?? "",
            Model = "imported",
            CreatedAt = DateTimeOffset.UtcNow,
        };
    }

    [GeneratedRegex(@"```(?:json)?\s*([\s\S]*?)```")]
    private static partial Regex FenceRegex();

    [GeneratedRegex(@"[^a-z0-9]+")]
    private static partial Regex SlugRegex();
}
