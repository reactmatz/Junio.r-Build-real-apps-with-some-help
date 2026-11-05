using System.Text.Json;
using System.Text.Json.Serialization;

namespace Junior.Core;

// ============================================================================================
// Domain schemas. Mirrored 1:1 in src/lib/types.ts (camelCase on the wire).
// ============================================================================================

/// <summary>Storyboard task status, driven by the user and by PR reviews.</summary>
/// <remarks>Serialized camelCase: todo | active | inReview | done.</remarks>
public enum StoryStatus { Todo, Active, InReview, Done }

/// <summary>One step of the rebuild (Module A output).</summary>
public sealed record StoryTask
{
    public required string Id { get; init; }
    public required string Title { get; init; }
    /// <summary>What to build, in plain words.</summary>
    public required string Description { get; init; }
    /// <summary>The pedagogical "why": the decision the original project made and its trade-offs.</summary>
    public required string ArchitecturalReasoning { get; init; }
    /// <summary>Paths (relative to the workspace) the user creates in this step.</summary>
    public required IReadOnlyList<string> FilesToCreate { get; init; }
    public required IReadOnlyList<string> ExpectedConcepts { get; init; }
    /// <summary>Verifiable acceptance criteria; the reviewer turns them into simulated CI tests.</summary>
    public required IReadOnlyList<string> TestCriteria { get; init; }
    public IReadOnlyList<string> SetupCommands { get; init; } = [];
    public int EstimatedMinutes { get; init; } = 20;
    public StoryStatus Status { get; init; } = StoryStatus.Todo;
}

public sealed record Milestone
{
    public required string Id { get; init; }
    public required string Title { get; init; }
    public required string Goal { get; init; }
    public required IReadOnlyList<StoryTask> Tasks { get; init; }
}

public sealed record ArchitectureLayer(string Name, string Technology, string Responsibility);

/// <summary>Result of reverse-engineering a repository (Module A).</summary>
public sealed record RepositoryAnalysis
{
    public required string Id { get; init; }
    public required string RepoUrl { get; init; }
    public required string Owner { get; init; }
    public required string Name { get; init; }
    public required string DefaultBranch { get; init; }
    public required string Summary { get; init; }
    public required IReadOnlyList<string> Stack { get; init; }
    public required IReadOnlyList<ArchitectureLayer> Architecture { get; init; }
    public required IReadOnlyList<Milestone> Milestones { get; init; }
    public required int FileCount { get; init; }
    /// <summary>Plain-text file tree that was sent to the model (kept as context for reviews).</summary>
    public required string FileTree { get; init; }
    public required string Model { get; init; }
    public required DateTimeOffset CreatedAt { get; init; }
}

[JsonConverter(typeof(JsonStringEnumConverter<ReviewStatus>))]
public enum ReviewStatus
{
    [JsonStringEnumMemberName("APPROVED")] Approved,
    [JsonStringEnumMemberName("CHANGES_REQUESTED")] ChangesRequested,
}

public sealed record CiCdResult(string TestName, bool Passed, string Output);

public sealed record ReviewComment(string File, int? Line, string Severity, string Message, string? Suggestion);

/// <summary>AI Tech Lead review of a simulated Pull Request (Module B).</summary>
public sealed record PullRequestReview
{
    public required string Id { get; init; }
    public required string TaskId { get; init; }
    public required int Number { get; init; }
    public required string Title { get; init; }
    public required ReviewStatus Status { get; init; }
    /// <summary>Markdown: overall analysis (bugs, practices, security).</summary>
    public required string Feedback { get; init; }
    public required IReadOnlyList<ReviewComment> Comments { get; init; }
    public required IReadOnlyList<CiCdResult> CiCdResults { get; init; }
    public required DateTimeOffset CreatedAt { get; init; }
}

/// <summary>What the phone companion needs to render, pushed on every change (Module C).</summary>
public sealed record CompanionSyncState
{
    public required string HostName { get; init; }
    public required string? ProjectId { get; init; }
    public required string? ProjectName { get; init; }
    public required Milestone? ActiveMilestone { get; init; }
    public required StoryTask? ActiveTask { get; init; }
    public required int DoneTasks { get; init; }
    public required int TotalTasks { get; init; }
    public required PullRequestReview? LastReview { get; init; }
    public required IReadOnlyList<TerminalLine> TerminalTail { get; init; }
    public required bool CommandRunning { get; init; }
}

public enum TerminalStream { Stdout, Stderr, System }

public sealed record TerminalLine(DateTimeOffset At, TerminalStream Stream, string Text);

/// <summary>Lightweight list item for the projects screen.</summary>
public sealed record ProjectSummary(string Id, string Name, string Owner, string RepoUrl, IReadOnlyList<string> Stack, int DoneTasks, int TotalTasks, DateTimeOffset CreatedAt);

/// <summary>Live progress of a long job (analysis / review), for the UI progress bar.</summary>
public sealed record JobProgress(string Id, string Title, string Step, int Done, int Total, string State = "running");

public sealed record FileNode(string Path, string Name, bool IsDir, long Size, IReadOnlyList<FileNode>? Children);

/// <summary>Error whose message is safe and useful to show to the user.</summary>
public class HostException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>The provider is temporarily overloaded (Gemini 503 / Claude 529): worth retrying on a fallback model.</summary>
public sealed class AiOverloadedException(string message) : HostException(message);

/// <summary>Per-minute rate limit (429): worth waiting and retrying the same model.</summary>
public sealed class AiRateLimitedException(string message) : HostException(message);

public static class Json
{
    public static readonly JsonSerializerOptions Options = Create();

    private static JsonSerializerOptions Create()
    {
        var o = new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true };
        o.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase));
        return o;
    }
}
