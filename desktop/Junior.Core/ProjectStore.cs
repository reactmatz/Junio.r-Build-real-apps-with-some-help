using System.Text;
using System.Text.Json;

namespace Junior.Core;

/// <summary>
/// Projects on disk: %APPDATA%\Junio.r\projects\{id}\ holds analysis.json (storyboard + progress), reviews.json
/// and workspace\ — the folder where the user rebuilds the project (opened in the editor and the terminal).
/// </summary>
public sealed class ProjectStore(string dataDir)
{
    private const long MaxEditableBytes = 2 * 1024 * 1024;
    private readonly string _root = Path.Combine(dataDir, "projects");
    private readonly Lock _gate = new();

    private string Dir(string id)
    {
        if (string.IsNullOrWhiteSpace(id) || id.Any(c => !(char.IsLetterOrDigit(c) || c is '-' or '_' or '.')) || id.Contains(".."))
            throw new HostException("Invalid project id.");
        return Path.Combine(_root, id);
    }

    public string WorkspaceDir(string id) => Path.Combine(Dir(id), "workspace");

    // ---------------------------------------------------------------- projects

    public RepositoryAnalysis Create(RepositoryAnalysis a)
    {
        Directory.CreateDirectory(WorkspaceDir(a.Id));
        Save(a);
        var readme = Path.Combine(WorkspaceDir(a.Id), "README.md");
        if (!File.Exists(readme))
            File.WriteAllText(readme, a.RepoUrl.Length == 0
                ? $"# {a.Name}\n\nFree-form Junio.r workspace.\n"
                : $"# {a.Name} — rebuild\n\nRebuilding [{a.Owner}/{a.Name}]({a.RepoUrl}) step by step with Junio.r.\n");
        return a;
    }

    /// <summary>A free-form workspace without a storyboard (editor + terminal + mentor). Reused if it already exists.</summary>
    public RepositoryAnalysis CreateBlank(string? name)
    {
        var clean = string.Join("-", (string.IsNullOrWhiteSpace(name) ? "playground" : name.Trim().ToLowerInvariant())
            .Split(Path.GetInvalidFileNameChars().Concat([' ', '/', '\\', '.']).ToArray(), StringSplitOptions.RemoveEmptyEntries));
        if (clean.Length == 0) clean = "playground";
        var id = $"local-{clean}";
        try { return Get(id); } catch (HostException) { }
        return Create(new RepositoryAnalysis
        {
            Id = id,
            RepoUrl = "",
            Owner = "local",
            Name = clean,
            DefaultBranch = "main",
            Summary = "Free-form workspace (no storyboard).",
            Stack = [],
            Architecture = [],
            Milestones = [],
            FileCount = 0,
            FileTree = "",
            Model = "",
            CreatedAt = DateTimeOffset.UtcNow,
        });
    }

    public void Save(RepositoryAnalysis a)
    {
        lock (_gate)
        {
            Directory.CreateDirectory(Dir(a.Id));
            WriteAtomic(Path.Combine(Dir(a.Id), "analysis.json"), JsonSerializer.Serialize(a, Json.Options));
        }
    }

    public RepositoryAnalysis Get(string id)
    {
        var file = Path.Combine(Dir(id), "analysis.json");
        lock (_gate)
        {
            if (!File.Exists(file)) throw new HostException("This project no longer exists.");
            return JsonSerializer.Deserialize<RepositoryAnalysis>(File.ReadAllText(file), Json.Options)
                   ?? throw new HostException("This project's data is damaged.");
        }
    }

    public IReadOnlyList<ProjectSummary> List()
    {
        if (!Directory.Exists(_root)) return [];
        var list = new List<ProjectSummary>();
        foreach (var d in Directory.EnumerateDirectories(_root))
        {
            try
            {
                var a = Get(Path.GetFileName(d));
                var tasks = a.Milestones.SelectMany(m => m.Tasks).ToList();
                list.Add(new ProjectSummary(a.Id, a.Name, a.Owner, a.RepoUrl, a.Stack, tasks.Count(t => t.Status == StoryStatus.Done), tasks.Count, a.CreatedAt));
            }
            catch (Exception ex) when (ex is HostException or JsonException or IOException)
            {
                // skip damaged folders
            }
        }
        return [.. list.OrderByDescending(p => p.CreatedAt)];
    }

    public void Delete(string id)
    {
        var d = Dir(id);
        if (Directory.Exists(d)) Directory.Delete(d, recursive: true);
    }

    /// <summary>Sets a task's status. Finishing a task activates the next one (across milestones).</summary>
    public RepositoryAnalysis SetTaskStatus(string id, string taskId, StoryStatus status)
    {
        lock (_gate)
        {
            var a = Get(id);
            var all = a.Milestones.SelectMany(m => m.Tasks).ToList();
            var idx = all.FindIndex(t => t.Id == taskId);
            if (idx < 0) throw new HostException("Task not found.");
            string? activate = null;
            if (status == StoryStatus.Done)
                activate = all.Skip(idx + 1).FirstOrDefault(t => t.Status == StoryStatus.Todo)?.Id;

            var next = a with
            {
                Milestones = [.. a.Milestones.Select(m => m with
                {
                    Tasks = [.. m.Tasks.Select(t =>
                        t.Id == taskId ? t with { Status = status }
                        : t.Id == activate ? t with { Status = StoryStatus.Active }
                        // only one active task at a time
                        : status == StoryStatus.Active && t.Status == StoryStatus.Active ? t with { Status = StoryStatus.Todo }
                        : t)],
                })],
            };
            Save(next);
            return next;
        }
    }

    public static (Milestone? Milestone, StoryTask? Task) ActiveTask(RepositoryAnalysis a)
    {
        foreach (var m in a.Milestones)
            foreach (var t in m.Tasks)
                if (t.Status is StoryStatus.Active or StoryStatus.InReview) return (m, t);
        foreach (var m in a.Milestones)
            foreach (var t in m.Tasks)
                if (t.Status == StoryStatus.Todo) return (m, t);
        return (a.Milestones.LastOrDefault(), null);
    }

    // ---------------------------------------------------------------- reviews

    public IReadOnlyList<PullRequestReview> Reviews(string id)
    {
        var file = Path.Combine(Dir(id), "reviews.json");
        lock (_gate)
        {
            try
            {
                return File.Exists(file) ? JsonSerializer.Deserialize<List<PullRequestReview>>(File.ReadAllText(file), Json.Options) ?? [] : [];
            }
            catch (JsonException)
            {
                return [];
            }
        }
    }

    public void AddReview(string id, PullRequestReview r)
    {
        lock (_gate)
        {
            var list = Reviews(id).Prepend(r).Take(200).ToList();
            WriteAtomic(Path.Combine(Dir(id), "reviews.json"), JsonSerializer.Serialize(list, Json.Options));
        }
    }

    // ---------------------------------------------------------------- workspace files

    /// <summary>Resolves a workspace-relative path; rejects anything that escapes the workspace.</summary>
    public string Resolve(string id, string relative)
    {
        var ws = Path.GetFullPath(WorkspaceDir(id));
        var rel = (relative ?? "").Replace('\\', '/').TrimStart('/');
        if (rel.Length == 0 || rel.Split('/').Any(p => p is ".." or "")) throw new HostException("Invalid file path.");
        var full = Path.GetFullPath(Path.Combine(ws, rel));
        if (!full.StartsWith(ws + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new HostException("Invalid file path.");
        return full;
    }

    private static readonly HashSet<string> SkipDirs = new(StringComparer.OrdinalIgnoreCase) { "node_modules", ".git", "bin", "obj", "dist", "build", ".next", ".venv", "target" };

    public FileNode Tree(string id)
    {
        var ws = WorkspaceDir(id);
        Directory.CreateDirectory(ws);
        return Walk(ws, ws, 0);

        static FileNode Walk(string root, string dir, int depth)
        {
            var children = new List<FileNode>();
            if (depth < 12)
            {
                foreach (var d in Directory.EnumerateDirectories(dir).Order(StringComparer.OrdinalIgnoreCase))
                {
                    var name = Path.GetFileName(d);
                    children.Add(SkipDirs.Contains(name)
                        ? new FileNode(Rel(root, d), name, true, 0, []) // shown, not expanded
                        : Walk(root, d, depth + 1));
                }
                foreach (var f in Directory.EnumerateFiles(dir).Order(StringComparer.OrdinalIgnoreCase))
                    children.Add(new FileNode(Rel(root, f), Path.GetFileName(f), false, new FileInfo(f).Length, null));
            }
            return new FileNode(depth == 0 ? "" : Rel(root, dir), Path.GetFileName(dir), true, 0, children);
        }

        static string Rel(string root, string p) => Path.GetRelativePath(root, p).Replace('\\', '/');
    }

    public string ReadFile(string id, string path)
    {
        var f = Resolve(id, path);
        if (!File.Exists(f)) throw new HostException("File not found.");
        if (new FileInfo(f).Length > MaxEditableBytes) throw new HostException("This file is too large to open in the editor.");
        return File.ReadAllText(f);
    }

    public void WriteFile(string id, string path, string content)
    {
        var f = Resolve(id, path);
        Directory.CreateDirectory(Path.GetDirectoryName(f)!);
        File.WriteAllText(f, content, new UTF8Encoding(false));
    }

    public void CreateFolder(string id, string path) => Directory.CreateDirectory(Resolve(id, path));

    public void DeletePath(string id, string path)
    {
        var f = Resolve(id, path);
        if (Directory.Exists(f)) Directory.Delete(f, recursive: true);
        else if (File.Exists(f)) File.Delete(f);
    }

    /// <summary>Text files for a review: the task's files first, then other recent source files, within a size budget.</summary>
    public List<(string Path, string Content)> FilesForReview(string id, StoryTask task, int budgetChars = 30_000)
    {
        var ws = Path.GetFullPath(WorkspaceDir(id));
        var all = Directory.Exists(ws)
            ? Directory.EnumerateFiles(ws, "*", SearchOption.AllDirectories)
                .Where(f => !Path.GetRelativePath(ws, f).Replace('\\', '/').Split('/').Any(SkipDirs.Contains))
                .Select(f => (Full: f, Rel: Path.GetRelativePath(ws, f).Replace('\\', '/')))
                .ToList()
            : [];
        var wanted = new HashSet<string>(task.FilesToCreate.Select(p => p.Replace('\\', '/').TrimStart('/')), StringComparer.OrdinalIgnoreCase);
        var ordered = all
            .OrderByDescending(f => wanted.Contains(f.Rel))
            .ThenByDescending(f => File.GetLastWriteTimeUtc(f.Full));
        var result = new List<(string, string)>();
        var used = 0;
        foreach (var (full, rel) in ordered)
        {
            if (new FileInfo(full).Length > 200_000) continue;
            string text;
            try { text = File.ReadAllText(full); } catch (IOException) { continue; }
            if (text.Contains('\0')) continue; // binary
            if (used + text.Length > budgetChars && result.Count > 0) break;
            used += text.Length;
            result.Add((rel, text));
        }
        return result;
    }

    private static void WriteAtomic(string path, string text)
    {
        var tmp = path + ".tmp";
        File.WriteAllText(tmp, text);
        File.Move(tmp, path, overwrite: true);
    }
}
