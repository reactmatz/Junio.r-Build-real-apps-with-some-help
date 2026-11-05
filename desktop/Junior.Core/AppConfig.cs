using System.Text.Json;

namespace Junior.Core;

public sealed record AppConfig
{
    /// <summary>Google AI Studio key. Falls back to the GEMINI_API_KEY environment variable.</summary>
    public string? GeminiApiKey { get; init; }
    /// <summary>Gemini model id. The 1.5 family was shut down in 2025; 3.8 Flash is the current GA Flash.</summary>
    public string Model { get; init; } = "gemini-3.8-flash";
    /// <summary>"gemini" (free tier available) or "claude".</summary>
    public string Provider { get; init; } = AiProviders.Gemini;
    /// <summary>Anthropic Console key. Falls back to the ANTHROPIC_API_KEY environment variable.</summary>
    public string? AnthropicApiKey { get; init; }
    /// <summary>Claude model id. Haiku is the cheapest and is plenty for storyboards and reviews.</summary>
    public string ClaudeModel { get; init; } = "claude-haiku-5-5";
    /// <summary>Optional GitHub token: private repos and a higher API rate limit (60 → 5,000 requests/hour).</summary>
    public string? GitHubToken { get; init; }
    /// <summary>Port for "Open in browser" and the phone companion.</summary>
    public int CompanionPort { get; init; } = 8080;
    /// <summary>Listen on the local network (phone companion) instead of localhost only.</summary>
    public bool CompanionLan { get; init; }
    public string? LastProjectId { get; init; }

    public string? ResolvedGeminiKey =>
        !string.IsNullOrWhiteSpace(GeminiApiKey) ? GeminiApiKey.Trim() : Environment.GetEnvironmentVariable("GEMINI_API_KEY");

    public string? ResolvedAnthropicKey =>
        !string.IsNullOrWhiteSpace(AnthropicApiKey) ? AnthropicApiKey.Trim() : Environment.GetEnvironmentVariable("ANTHROPIC_API_KEY");

    /// <summary>Provider, key and model for AI calls, with a cheaper fallback model when the primary one is overloaded.</summary>
    public AiTarget Target() => Provider == AiProviders.Claude
        ? new AiTarget(AiProviders.Claude, ResolvedAnthropicKey ?? "", ClaudeModel,
            ClaudeModel.Contains("haiku", StringComparison.OrdinalIgnoreCase) ? null : "claude-haiku-5-5")
        : new AiTarget(AiProviders.Gemini, ResolvedGeminiKey ?? "", Model,
            Model.Contains("lite", StringComparison.OrdinalIgnoreCase) ? "gemini-3.8-flash" : "gemini-3.5-flash-lite");

    public string? ResolvedGitHubToken =>
        !string.IsNullOrWhiteSpace(GitHubToken) ? GitHubToken.Trim() : Environment.GetEnvironmentVariable("GITHUB_TOKEN");
}

/// <summary>Settings shown in the UI. Secrets never leave the PC: the UI only learns whether they are set.</summary>
public sealed record SettingsView(string Provider, bool HasGeminiKey, bool GeminiKeyFromEnv, string Model,
    bool HasAnthropicKey, bool AnthropicKeyFromEnv, string ClaudeModel, bool HasGitHubToken, int CompanionPort, bool CompanionLan);

public sealed class ConfigStore(string dataDir)
{
    public static string DefaultDataDir { get; } = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Junio.r");

    public ConfigStore() : this(DefaultDataDir) { }

    public string DataDir { get; } = dataDir;
    private string FilePath => Path.Combine(DataDir, "config.json");
    private readonly Lock _gate = new();

    public AppConfig Load()
    {
        lock (_gate)
        {
            try
            {
                return File.Exists(FilePath)
                    ? JsonSerializer.Deserialize<AppConfig>(File.ReadAllText(FilePath), Json.Options) ?? new()
                    : new();
            }
            catch (JsonException)
            {
                return new(); // corrupted file: defaults
            }
        }
    }

    public AppConfig Update(Func<AppConfig, AppConfig> change)
    {
        lock (_gate)
        {
            var next = change(LoadUnlocked());
            Directory.CreateDirectory(DataDir);
            File.WriteAllText(FilePath, JsonSerializer.Serialize(next, Json.Options));
            return next;
        }
    }

    private AppConfig LoadUnlocked()
    {
        try
        {
            return File.Exists(FilePath) ? JsonSerializer.Deserialize<AppConfig>(File.ReadAllText(FilePath), Json.Options) ?? new() : new();
        }
        catch (JsonException)
        {
            return new();
        }
    }

    public SettingsView View()
    {
        var c = Load();
        return new SettingsView(
            c.Provider,
            c.ResolvedGeminiKey is { Length: > 0 },
            string.IsNullOrWhiteSpace(c.GeminiApiKey) && c.ResolvedGeminiKey is { Length: > 0 },
            c.Model,
            c.ResolvedAnthropicKey is { Length: > 0 },
            string.IsNullOrWhiteSpace(c.AnthropicApiKey) && c.ResolvedAnthropicKey is { Length: > 0 },
            c.ClaudeModel,
            c.ResolvedGitHubToken is { Length: > 0 }, c.CompanionPort, c.CompanionLan);
    }
}
