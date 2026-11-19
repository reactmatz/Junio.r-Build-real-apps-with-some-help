using System.Diagnostics;
using System.Net.Http.Headers;
using System.Reflection;
using System.Text.Json;

namespace Junior.Core;

/// <summary>
/// Every UI action goes through here, whatever the transport: the desktop window (WebView2 postMessage)
/// or a browser / phone (WebSocket via <see cref="CompanionServer"/>). Commands that touch secrets,
/// run shell commands or delete data are refused for remote devices.
/// </summary>
public sealed class CommandRouter : IDisposable
{
    private static readonly HashSet<string> PcOnly =
    [
        "save_settings", "delete_project", "run_command", "companion_set_lan", "companion_new_code", "companion_revoke",
        "open_in_browser", "reveal_workspace", "delete_path", "delete_course", "delete_quiz",
    ];

    private readonly ConfigStore _config;
    private readonly ProjectStore _projects;
    private readonly StoryboardEngine _storyboard;
    private readonly CodeReviewer _reviewer;
    private readonly MentorService _mentor;
    private readonly TerminalService _terminal = new();
    private readonly CourseStore _courses;
    private readonly QuizStore _quizzes;
    private readonly QuizExplainer _explainer;
    private readonly CompanionServer _companion;
    private readonly Lock _jobGate = new();
    private bool _busy;
    private CancellationTokenSource? _jobCts; // the running AI job, cancelled by "cancel_job"
    private DateTime _lastTerminalSync = DateTime.MinValue;

    /// <summary>(event name, payload) pushed to the window and to every paired device.</summary>
    public event Action<string, object>? Event;

    public static string Version { get; } =
        Assembly.GetEntryAssembly()?.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion.Split('+')[0] ?? "0.0.0";

    public CommandRouter(ConfigStore config, string webRoot)
    {
        _config = config;
        _projects = new ProjectStore(config.DataDir);
        _courses = new CourseStore(config.DataDir);
        _quizzes = new QuizStore(config.DataDir);
        var http = new HttpClient { Timeout = TimeSpan.FromMinutes(4) };
        http.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("Junio.r", Version));
        var ai = new AiClient(new GeminiClient(http), new ClaudeClient(http));
        _storyboard = new StoryboardEngine(new RepositoryIngestor(http), ai, Path.Combine(config.DataDir, "analysis-cache"));
        _reviewer = new CodeReviewer(ai);
        _mentor = new MentorService(ai);
        _explainer = new QuizExplainer(ai, _quizzes);
        _companion = new CompanionServer(this, config.DataDir, webRoot);
        _companion.Changed += () => Emit("companion", _companion.Info(_config.Load()));
        _terminal.Line += l =>
        {
            Emit("terminal", l);
            if (DateTime.UtcNow - _lastTerminalSync > TimeSpan.FromSeconds(1)) // throttle the phone snapshot
            {
                _lastTerminalSync = DateTime.UtcNow;
                EmitSync();
            }
        };
        _terminal.RunningChanged += running => { Emit("terminal_state", new { running, cwd = _terminal.CurrentDir }); EmitSync(); };
    }

    /// <summary>Starts "Open in browser" (+ phone access if enabled). Called once by the host, off the UI thread.</summary>
    public void StartCompanion()
    {
        var cfg = _config.Load();
        try
        {
            _companion.Start(cfg.CompanionPort, cfg.CompanionLan);
        }
        catch (HostException)
        {
            // reported through companion_info.error
        }
    }

    private void Emit(string name, object payload) => Event?.Invoke(name, payload);

    public async Task<object?> HandleAsync(string cmd, JsonElement args, bool remote)
    {
        if (remote && PcOnly.Contains(cmd)) throw new HostException("This action is only available on the PC.");
        var cfg = _config.Load();
        switch (cmd)
        {
            case "app_info":
                return new { version = Version, dataDir = remote ? null : _config.DataDir, machine = Environment.MachineName };

            // ---------------------------------------------------------------- settings
            case "get_settings":
                return _config.View();
            case "save_settings":
            {
                var key = OptArg<string>(args, "geminiApiKey");
                var gh = OptArg<string>(args, "githubToken");
                var model = OptArg<string>(args, "model");
                var aKey = OptArg<string>(args, "anthropicApiKey");
                var cModel = OptArg<string>(args, "claudeModel");
                var provider = OptArg<string>(args, "provider");
                _config.Update(c => c with
                {
                    Provider = provider is AiProviders.Gemini or AiProviders.Claude ? provider : c.Provider,
                    AnthropicApiKey = OptArg<bool>(args, "clearAnthropicKey") ? null : string.IsNullOrWhiteSpace(aKey) ? c.AnthropicApiKey : aKey.Trim(),
                    ClaudeModel = string.IsNullOrWhiteSpace(cModel) ? c.ClaudeModel : cModel.Trim(),
                    GeminiApiKey = OptArg<bool>(args, "clearGeminiKey") ? null : string.IsNullOrWhiteSpace(key) ? c.GeminiApiKey : key.Trim(),
                    GitHubToken = OptArg<bool>(args, "clearGitHubToken") ? null : string.IsNullOrWhiteSpace(gh) ? c.GitHubToken : gh.Trim(),
                    Model = string.IsNullOrWhiteSpace(model) ? c.Model : model.Trim(),
                });
                return _config.View();
            }

            // ---------------------------------------------------------------- Module A
            case "analyze_repository":
            {
                var url = Arg<string>(args, "repoUrl");
                var target = cfg.Target();
                var analysis = await Exclusive("Analyzing repository", async (report, ct) =>
                    _projects.Create(await _storyboard.AnalyzeRepositoryAsync(url, target, cfg.ResolvedGitHubToken,
                        (step, done, total) => report(step, done, total), ct)));
                _config.Update(c => c with { LastProjectId = analysis.Id });
                EmitSync();
                return analysis;
            }
            case "cancel_job":
            {
                lock (_jobGate) _jobCts?.Cancel();
                return null;
            }
            case "import_storyboard":
            {
                var imported = _projects.Create(StoryboardImport.Parse(Arg<string>(args, "json")));
                _config.Update(c => c with { LastProjectId = imported.Id });
                EmitSync();
                return imported;
            }
            case "create_blank_project":
            {
                var blank = _projects.CreateBlank(OptArg<string>(args, "name"));
                _config.Update(c => c with { LastProjectId = blank.Id });
                EmitSync();
                return blank;
            }
            case "list_projects":
                return _projects.List();
            case "get_project":
            {
                var id = Arg<string>(args, "id");
                var a = _projects.Get(id);
                if (!remote) _config.Update(c => c with { LastProjectId = id });
                return a;
            }
            case "last_project":
                return cfg.LastProjectId is { } last && _projects.List().Any(p => p.Id == last) ? last : null;
            case "delete_project":
                _projects.Delete(Arg<string>(args, "id"));
                EmitSync();
                return null;
            case "set_task_status":
            {
                var a = _projects.SetTaskStatus(Arg<string>(args, "projectId"), Arg<string>(args, "taskId"), Arg<StoryStatus>(args, "status"));
                Emit("project", a);
                EmitSync();
                return a;
            }

            // ---------------------------------------------------------------- workspace
            case "list_files":
                return _projects.Tree(Arg<string>(args, "projectId"));
            case "read_file":
                return _projects.ReadFile(Arg<string>(args, "projectId"), Arg<string>(args, "path"));
            case "write_file":
                _projects.WriteFile(Arg<string>(args, "projectId"), Arg<string>(args, "path"), Arg<string>(args, "content"));
                return null;
            case "create_folder":
                _projects.CreateFolder(Arg<string>(args, "projectId"), Arg<string>(args, "path"));
                return null;
            case "delete_path":
                _projects.DeletePath(Arg<string>(args, "projectId"), Arg<string>(args, "path"));
                return null;
            case "reveal_workspace":
            {
                var dir = _projects.WorkspaceDir(Arg<string>(args, "projectId"));
                Directory.CreateDirectory(dir);
                Process.Start(new ProcessStartInfo(dir) { UseShellExecute = true });
                return null;
            }

            // ---------------------------------------------------------------- Module B
            case "submit_pr":
            {
                var projectId = Arg<string>(args, "projectId");
                var taskId = Arg<string>(args, "taskId");
                var a = _projects.Get(projectId);
                var task = a.Milestones.SelectMany(m => m.Tasks).FirstOrDefault(t => t.Id == taskId) ?? throw new HostException("Task not found.");
                var target = cfg.Target();
                _projects.SetTaskStatus(projectId, taskId, StoryStatus.InReview);
                Emit("project", _projects.Get(projectId));
                PullRequestReview review;
                try
                {
                    review = await Exclusive($"PR · {task.Title}", async (report, ct) =>
                    {
                        report("Collecting changed files", 1, 3);
                        var files = _projects.FilesForReview(projectId, task);
                        report("AI Tech Lead is reviewing", 2, 3);
                        var number = _projects.Reviews(projectId).Count + 1;
                        return await _reviewer.ReviewPullRequestAsync(CodeReviewer.FormatFiles(files), task, CodeReviewer.RepoContext(a), target, number,
                            wait => report(wait, 2, 3), ct);
                    });
                }
                catch
                {
                    Emit("project", _projects.SetTaskStatus(projectId, taskId, StoryStatus.Active));
                    throw;
                }
                _projects.AddReview(projectId, review);
                var updated = _projects.SetTaskStatus(projectId, taskId, review.Status == ReviewStatus.Approved ? StoryStatus.Done : StoryStatus.Active);
                Emit("review", review);
                Emit("project", updated);
                EmitSync();
                return review;
            }
            case "ask_mentor":
            {
                var a = _projects.Get(Arg<string>(args, "projectId"));
                var taskId = OptArg<string>(args, "taskId");
                var task = taskId is null ? ProjectStore.ActiveTask(a).Task : a.Milestones.SelectMany(m => m.Tasks).FirstOrDefault(t => t.Id == taskId);
                return await _mentor.AskAsync(Arg<string>(args, "question"), a, task, cfg.Target());
            }
            case "list_reviews":
                return _projects.Reviews(Arg<string>(args, "projectId"));

            // ---------------------------------------------------------------- courses (Learn)
            case "list_courses":
                return new { courses = _courses.List(), done = _courses.DoneCounts() };
            case "get_course":
                return _courses.Get(Arg<string>(args, "id"));
            case "import_course":
                return _courses.Save(CourseImport.Parse(Arg<string>(args, "json")));
            case "delete_course":
                _courses.Delete(Arg<string>(args, "id"));
                return null;
            case "course_progress":
                return _courses.Progress(Arg<string>(args, "courseId"));
            case "save_lesson":
                return _courses.SaveLesson(Arg<string>(args, "courseId"), Arg<string>(args, "lessonId"), OptArg<string>(args, "code"), OptArg<bool?>(args, "done"));

            // ---------------------------------------------------------------- quizzes (flashcards)
            case "list_quizzes":
                return new { decks = _quizzes.List(), progress = _quizzes.Progress() };
            case "get_quiz":
                return _quizzes.Get(Arg<string>(args, "id"));
            case "import_quiz":
                return _quizzes.Save(QuizImport.Parse(Arg<string>(args, "json")));
            case "delete_quiz":
                _quizzes.Delete(Arg<string>(args, "id"));
                return null;
            case "save_quiz_card":
                return _quizzes.SaveCard(Arg<string>(args, "deckId"), Arg<string>(args, "cardId"), Arg<int>(args, "box"),
                    Arg<DateTimeOffset>(args, "due"), Arg<bool>(args, "right"));
            case "explain_quiz_card":
                return await _explainer.ExplainAsync(Arg<string>(args, "deckId"), Arg<string>(args, "cardId"), cfg.Target(), OptArg<bool>(args, "refresh"));
            case "quiz_follow_up":
                return await _explainer.FollowUpAsync(Arg<string>(args, "deckId"), Arg<string>(args, "cardId"), Arg<string>(args, "question"), cfg.Target());
            case "reset_quiz":
                _quizzes.Reset(Arg<string>(args, "deckId"));
                return null;

            // ---------------------------------------------------------------- terminal
            case "run_command":
            {
                var projectId = Arg<string>(args, "projectId");
                _terminal.Run(Arg<string>(args, "command"), _projects.WorkspaceDir(projectId));
                return null;
            }
            case "stop_command":
                _terminal.Stop();
                return null;
            case "terminal_tail":
                return new { running = _terminal.Running, cwd = _terminal.CurrentDir, lines = _terminal.Tail() };
            case "clear_terminal":
                _terminal.Clear();
                return null;

            // ---------------------------------------------------------------- Module C
            case "sync_state":
                return SyncState();
            case "companion_info":
                return _companion.Info(cfg);
            case "companion_set_lan":
            {
                var lan = Arg<bool>(args, "lan");
                var next = _config.Update(c => c with { CompanionLan = lan });
                await Task.Run(() => _companion.Restart(next.CompanionPort, lan));
                return _companion.Info(next);
            }
            case "companion_new_code":
                _companion.NewPairingCode();
                return _companion.Info(cfg);
            case "companion_revoke":
                _companion.Revoke(Arg<string>(args, "id"));
                return _companion.Info(cfg);
            case "open_in_browser":
            {
                var url = _companion.LocalLoginUrl();
                try
                {
                    Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                }
                catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException)
                {
                    // no default browser: the UI shows the link
                }
                return url;
            }
            default:
                throw new HostException($"Unknown command: {cmd}");
        }
    }

    // ---------------------------------------------------------------- helpers

    /// <summary>Runs one AI job at a time and reports its progress as "job" events.</summary>
    private async Task<T> Exclusive<T>(string title, Func<Action<string, int, int>, CancellationToken, Task<T>> work)
    {
        CancellationTokenSource cts;
        lock (_jobGate)
        {
            if (_busy) throw new HostException("Another AI job is still running. Wait for it to finish.");
            _busy = true;
            _jobCts = cts = new CancellationTokenSource();
        }
        var id = Guid.NewGuid().ToString("N")[..8];
        void Report(string step, int done, int total) => Emit("job", new JobProgress(id, title, step, done, total));
        try
        {
            Report("Starting", 0, 0);
            var result = await work(Report, cts.Token);
            Emit("job", new JobProgress(id, title, "Done", 1, 1, "done"));
            return result;
        }
        catch (OperationCanceledException) when (cts.IsCancellationRequested)
        {
            // Finished steps stay in the analysis cache, so analyzing again resumes where it stopped.
            Emit("job", new JobProgress(id, title, "Cancelled", 0, 0, "cancelled"));
            throw new HostException("Cancelled.");
        }
        catch (Exception ex)
        {
            Emit("job", new JobProgress(id, title, ex is HostException ? ex.Message : "Failed", 0, 0, "failed"));
            throw;
        }
        finally
        {
            lock (_jobGate)
            {
                _busy = false;
                _jobCts = null;
            }
            cts.Dispose();
        }
    }

    public CompanionSyncState SyncState()
    {
        var cfg = _config.Load();
        RepositoryAnalysis? a = null;
        if (cfg.LastProjectId is { } id)
        {
            try { a = _projects.Get(id); } catch (HostException) { }
        }
        var (milestone, task) = a is null ? (null, null) : ProjectStore.ActiveTask(a);
        var tasks = a?.Milestones.SelectMany(m => m.Tasks).ToList() ?? [];
        return new CompanionSyncState
        {
            HostName = Environment.MachineName,
            ProjectId = a?.Id,
            ProjectName = a is null ? null : $"{a.Owner}/{a.Name}",
            ActiveMilestone = milestone,
            ActiveTask = task,
            DoneTasks = tasks.Count(t => t.Status == StoryStatus.Done),
            TotalTasks = tasks.Count,
            LastReview = a is null ? null : _projects.Reviews(a.Id).FirstOrDefault(),
            TerminalTail = _terminal.Tail(40),
            CommandRunning = _terminal.Running,
        };
    }

    private void EmitSync()
    {
        try
        {
            Emit("sync", SyncState());
        }
        catch (Exception ex) when (ex is IOException or JsonException or HostException)
        {
            // best effort
        }
    }

    private static T Arg<T>(JsonElement args, string name)
    {
        if (args.ValueKind != JsonValueKind.Object || !args.TryGetProperty(name, out var v) || v.ValueKind == JsonValueKind.Null)
            throw new HostException($"Missing argument: {name}");
        return v.Deserialize<T>(Json.Options) ?? throw new HostException($"Invalid argument: {name}");
    }

    private static T? OptArg<T>(JsonElement args, string name) =>
        args.ValueKind == JsonValueKind.Object && args.TryGetProperty(name, out var v) && v.ValueKind != JsonValueKind.Null
            ? v.Deserialize<T>(Json.Options)
            : default;

    public void Dispose()
    {
        _terminal.Dispose();
        _companion.Dispose();
    }
}
