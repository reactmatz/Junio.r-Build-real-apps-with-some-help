using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Junior.Core;

/// <summary>What the model gets to see of a repository.</summary>
public sealed record RepositorySnapshot(string Owner, string Name, string DefaultBranch, string Description, IReadOnlyList<string> Paths,
    string FileTree, IReadOnlyList<(string Path, string Content)> KeyFiles, bool Truncated);

/// <summary>
/// Reads a GitHub repository through the REST API (no clone, no git needed): metadata, the recursive file tree
/// and the files that explain the architecture (manifests, README, schemas, routes, entry points).
/// </summary>
public sealed partial class RepositoryIngestor(HttpClient http)
{
    // Budgets sized for free tiers: ~12k input tokens per analysis (was ~50k).
    private const int MaxTreeLines = 350;
    private const int MaxKeyFiles = 14;
    private const int MaxFileChars = 4_500;
    private const int MaxTotalChars = 40_000;

    private static readonly string[] Ignored =
    [
        "node_modules/", "dist/", "build/", "out/", "bin/", "obj/", ".git/", ".next/", "coverage/", "vendor/", "__pycache__/",
        ".venv/", "target/", ".idea/", ".vscode/", "Pods/", ".gradle/",
    ];

    private static readonly string[] BinaryExt =
    [
        ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".svg", ".woff", ".woff2", ".ttf", ".otf", ".mp4", ".mp3", ".zip", ".pdf",
        ".lock", ".exe", ".dll", ".jar", ".min.js", ".map",
    ];

    [GeneratedRegex(@"github\.com[/:](?<owner>[\w.-]+)/(?<repo>[\w.-]+?)(?:\.git)?(?:/|$|\?|#)", RegexOptions.IgnoreCase)]
    private static partial Regex RepoUrl();

    public static (string Owner, string Repo) Parse(string url)
    {
        var m = RepoUrl().Match((url ?? "").Trim() + "/");
        if (!m.Success) throw new HostException("Paste a GitHub repository URL, like https://github.com/owner/repo.");
        return (m.Groups["owner"].Value, m.Groups["repo"].Value);
    }

    public async Task<RepositorySnapshot> FetchAsync(string repoUrl, string? token, Action<string>? step = null, CancellationToken ct = default)
    {
        var (owner, repo) = Parse(repoUrl);
        step?.Invoke("Reading repository metadata");
        var meta = await GetJsonAsync($"https://api.github.com/repos/{owner}/{repo}", token, ct);
        var branch = (string?)meta["default_branch"] ?? "main";
        var description = (string?)meta["description"] ?? "";

        step?.Invoke("Extracting file tree");
        var tree = await GetJsonAsync($"https://api.github.com/repos/{owner}/{repo}/git/trees/{Uri.EscapeDataString(branch)}?recursive=1", token, ct);
        var truncated = (bool?)tree["truncated"] ?? false;
        var paths = (tree["tree"] as JsonArray ?? [])
            .Select(n => ((string?)n?["path"], (string?)n?["type"], (long?)n?["size"] ?? 0))
            .Where(x => x.Item1 is not null && x.Item2 == "blob" && !IsIgnored(x.Item1!))
            .Select(x => (Path: x.Item1!, Size: x.Item3))
            .ToList();
        if (paths.Count == 0) throw new HostException("This repository looks empty.");

        step?.Invoke("Reading key files");
        var picked = PickKeyFiles(paths);
        var files = new List<(string, string)>();
        var total = 0;
        foreach (var p in picked)
        {
            if (total >= MaxTotalChars) break;
            var content = await GetRawAsync(owner, repo, branch, p, token, ct);
            if (content is null) continue;
            content = Compact(content);
            if (content.Length > MaxFileChars) content = content[..MaxFileChars] + "\n… (truncated)";
            total += content.Length;
            files.Add((p, content));
        }

        return new RepositorySnapshot(owner, repo, branch, description, [.. paths.Select(p => p.Path)], RenderTree(paths.Select(p => p.Path)), files, truncated);
    }

    // ---------------------------------------------------------------- selection

    private static bool IsIgnored(string path) =>
        Ignored.Any(i => path.StartsWith(i, StringComparison.OrdinalIgnoreCase) || path.Contains("/" + i, StringComparison.OrdinalIgnoreCase))
        || BinaryExt.Any(e => path.EndsWith(e, StringComparison.OrdinalIgnoreCase));

    /// <summary>Ranks files by how much they say about the architecture.</summary>
    private static List<string> PickKeyFiles(List<(string Path, long Size)> paths)
    {
        static int Score(string p)
        {
            var f = Path.GetFileName(p).ToLowerInvariant();
            var depth = p.Count(c => c == '/');
            var s = f switch
            {
                "package.json" or "readme.md" or "pyproject.toml" or "go.mod" or "cargo.toml" or "pom.xml" or "build.gradle" or "composer.json" or "gemfile" => 100,
                "docker-compose.yml" or "docker-compose.yaml" or "dockerfile" or "schema.prisma" or "requirements.txt" => 90,
                "program.cs" or "startup.cs" or "appsettings.json" or "main.ts" or "main.tsx" or "index.ts" or "app.ts" or "server.ts" or "main.py" or "app.py" or "main.go" => 80,
                "vite.config.ts" or "next.config.js" or "next.config.mjs" or "tsconfig.json" or "angular.json" or "nest-cli.json" => 60,
                _ => 0,
            };
            if (f.EndsWith(".csproj") || f.EndsWith(".sln") || f.EndsWith(".slnx")) s = Math.Max(s, 85);
            if (f.EndsWith(".sql") || p.Contains("migration", StringComparison.OrdinalIgnoreCase)) s = Math.Max(s, 45);
            if (Regex.IsMatch(p, @"(route|router|controller|endpoint|api|schema|model|entity|store|service)s?[/.]", RegexOptions.IgnoreCase)) s = Math.Max(s, 55);
            if (p.StartsWith(".github/workflows/", StringComparison.OrdinalIgnoreCase)) s = Math.Max(s, 70);
            if (f.Contains("test") || f.Contains("spec")) s -= 30;
            return s - depth * 4;
        }
        return [.. paths.Where(p => p.Size < 300_000).Select(p => (p.Path, Score: Score(p.Path)))
            .Where(x => x.Score > 0).OrderByDescending(x => x.Score).ThenBy(x => x.Path.Length)
            .Take(MaxKeyFiles).Select(x => x.Path)];
    }

    /// <summary>Drops blank lines, trailing spaces and license headers' indentation becomes single spaces per level. Cuts ~25% of tokens.</summary>
    public static string Compact(string text)
    {
        var sb = new StringBuilder(text.Length);
        foreach (var raw in text.Replace("\r\n", "\n").Split('\n'))
        {
            var line = raw.TrimEnd();
            if (line.Length == 0) continue;
            var indent = 0;
            while (indent < line.Length && (line[indent] == ' ' || line[indent] == '\t')) indent++;
            var level = line[..indent].Replace("\t", "    ").Length / 2;
            sb.Append(' ', Math.Min(level, 12)).AppendLine(line[indent..]);
        }
        return sb.ToString();
    }

    /// <summary>Indented tree, folders first, capped so huge repos don't flood the prompt.</summary>
    public static string RenderTree(IEnumerable<string> paths)
    {
        var sb = new StringBuilder();
        var lines = 0;
        string[] previous = [];
        foreach (var p in paths.OrderBy(p => p, StringComparer.OrdinalIgnoreCase))
        {
            var parts = p.Split('/');
            var common = 0;
            while (common < parts.Length - 1 && common < previous.Length - 1 && parts[common] == previous[common]) common++;
            for (var i = common; i < parts.Length; i++)
            {
                if (++lines > MaxTreeLines) return sb.Append("… (tree truncated)\n").ToString();
                sb.Append(' ', i).Append(parts[i]).Append(i < parts.Length - 1 ? "/\n" : "\n");
            }
            previous = parts;
        }
        return sb.ToString();
    }

    // ---------------------------------------------------------------- HTTP

    private async Task<JsonNode> GetJsonAsync(string url, string? token, CancellationToken ct)
    {
        using var req = new HttpRequestMessage(HttpMethod.Get, url);
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github+json"));
        req.Headers.Add("X-GitHub-Api-Version", "2022-11-28");
        if (!string.IsNullOrWhiteSpace(token)) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var res = await http.SendAsync(req, ct);
        if (res.StatusCode == HttpStatusCode.NotFound)
            throw new HostException("Repository not found. If it's private, add a GitHub token in Settings.");
        if (res.StatusCode is HttpStatusCode.Forbidden or HttpStatusCode.TooManyRequests)
            throw new HostException("GitHub rate limit reached (60 requests/hour without a token). Add a GitHub token in Settings.");
        if (res.StatusCode == HttpStatusCode.Unauthorized) throw new HostException("Your GitHub token is invalid or expired.");
        res.EnsureSuccessStatusCode();
        return JsonNode.Parse(await res.Content.ReadAsStringAsync(ct)) ?? new JsonObject();
    }

    private async Task<string?> GetRawAsync(string owner, string repo, string branch, string path, string? token, CancellationToken ct)
    {
        var url = $"https://api.github.com/repos/{owner}/{repo}/contents/{string.Join('/', path.Split('/').Select(Uri.EscapeDataString))}?ref={Uri.EscapeDataString(branch)}";
        using var req = new HttpRequestMessage(HttpMethod.Get, url);
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github.raw+json"));
        if (!string.IsNullOrWhiteSpace(token)) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        try
        {
            using var res = await http.SendAsync(req, ct);
            if (!res.IsSuccessStatusCode) return null;
            var text = await res.Content.ReadAsStringAsync(ct);
            return text.Contains('\0') ? null : text; // binary
        }
        catch (HttpRequestException)
        {
            return null;
        }
    }
}
