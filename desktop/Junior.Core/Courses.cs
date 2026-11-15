using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Junior.Core;

// ------------------------------------------------------------------ model (docs/course-format.md)

public sealed record Course
{
    public required string Id { get; init; }
    public required string Title { get; init; }
    public string Description { get; init; } = "";
    public string Level { get; init; } = "";
    public IReadOnlyList<string> Tags { get; init; } = [];
    public required IReadOnlyList<CourseModule> Modules { get; init; }
    public DateTimeOffset ImportedAt { get; init; } = DateTimeOffset.Now;
}

public sealed record CourseModule(string Id, string Title, string Summary, IReadOnlyList<Lesson> Lessons);

public sealed record Lesson(string Id, string Title, string Content, Exercise? Exercise);

public sealed record Exercise
{
    /// <summary>html | css | javascript | jsx | typescript | csharp | sql | … (any Monaco language id).</summary>
    public required string Language { get; init; }
    public string Instructions { get; init; } = "";
    public string Starter { get; init; } = "";
    public string Solution { get; init; } = "";
    public string Hint { get; init; } = "";
    /// <summary>For CSS lessons: the HTML the user's CSS is applied to.</summary>
    public string Html { get; init; } = "";
    /// <summary>"tailwind" loads Tailwind in the preview.</summary>
    public string Preview { get; init; } = "";
    public IReadOnlyList<ExerciseCheck> Checks { get; init; } = [];
}

/// <summary>includes | notIncludes | regex (on the code) or js (a test run next to the code in the browser sandbox).</summary>
public sealed record ExerciseCheck(string Type, string Message, string Value = "", string Pattern = "", string Flags = "", string Code = "");

public sealed record CourseSummary(string Id, string Title, string Description, string Level, IReadOnlyList<string> Tags, int Modules, int Lessons, DateTimeOffset ImportedAt);

public sealed record LessonProgress(bool Done, string? Code, DateTimeOffset UpdatedAt);

public sealed record CourseProgress
{
    public Dictionary<string, LessonProgress> Lessons { get; init; } = new();
    public string? LastLessonId { get; init; }
}

// ------------------------------------------------------------------ import

/// <summary>
/// Reads a course JSON written by a person or by any AI. Lenient like the storyboard import: missing ids are
/// generated from titles, optional fields get defaults, a pasted ```json block is accepted.
/// </summary>
public static partial class CourseImport
{
    private const int MaxBytes = 8 * 1024 * 1024;
    private static readonly HashSet<string> CheckTypes = ["includes", "notincludes", "regex", "js"];

    private sealed record InCheck(string? Type, string? Message, string? Value, string? Pattern, string? Flags, string? Code);
    private sealed record InExercise(string? Language, string? Instructions, string? Starter, string? Solution, string? Hint, string? Html, string? Preview, List<InCheck>? Checks);
    private sealed record InLesson(string? Id, string? Title, string? Content, InExercise? Exercise);
    private sealed record InModule(string? Id, string? Title, string? Summary, List<InLesson>? Lessons);
    private sealed record InCourse(string? Id, string? Title, string? Description, string? Level, List<string>? Tags, List<InModule>? Modules);

    public static Course Parse(string json)
    {
        if (string.IsNullOrWhiteSpace(json)) throw new HostException("The file is empty.");
        if (Encoding.UTF8.GetByteCount(json) > MaxBytes) throw new HostException("The course file is larger than 8 MB.");
        json = json.Trim();
        var fence = FenceRegex().Match(json);
        if (fence.Success) json = fence.Groups[1].Value;

        InCourse c;
        try
        {
            c = JsonSerializer.Deserialize<InCourse>(json, new JsonSerializerOptions(Json.Options)
            {
                ReadCommentHandling = JsonCommentHandling.Skip,
                AllowTrailingCommas = true,
            }) ?? throw new HostException("The file has no course.");
        }
        catch (JsonException e)
        {
            throw new HostException($"This is not a valid course JSON (line {e.LineNumber + 1}): {e.Message.Split('.')[0]}.");
        }

        var title = Clean(c.Title);
        if (title.Length == 0) throw new HostException("The course needs a \"title\".");
        if (c.Modules is not { Count: > 0 }) throw new HostException("The course needs at least one module in \"modules\".");

        var ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var modules = new List<CourseModule>();
        for (var mi = 0; mi < c.Modules.Count; mi++)
        {
            var m = c.Modules[mi];
            var mTitle = Clean(m.Title);
            if (mTitle.Length == 0) mTitle = $"Module {mi + 1}";
            var lessons = new List<Lesson>();
            foreach (var (l, li) in (m.Lessons ?? []).Select((l, i) => (l, i)))
            {
                var lTitle = Clean(l.Title);
                if (lTitle.Length == 0) lTitle = $"Lesson {li + 1}";
                var content = (l.Content ?? "").Trim();
                if (content.Length == 0 && l.Exercise is null) continue; // nothing to learn here
                lessons.Add(new Lesson(UniqueId(l.Id, $"{mTitle}-{lTitle}", ids), lTitle, content, ToExercise(l.Exercise, lTitle)));
            }
            if (lessons.Count > 0) modules.Add(new CourseModule(UniqueId(m.Id, mTitle, ids), mTitle, Clean(m.Summary), lessons));
        }
        if (modules.Count == 0) throw new HostException("The course has no lessons (each lesson needs \"content\" or an \"exercise\").");

        return new Course
        {
            Id = Slug(string.IsNullOrWhiteSpace(c.Id) ? title : c.Id!),
            Title = title,
            Description = (c.Description ?? "").Trim(),
            Level = Clean(c.Level),
            Tags = (c.Tags ?? []).Select(Clean).Where(t => t.Length > 0).Distinct().Take(12).ToList(),
            Modules = modules,
        };
    }

    private static Exercise? ToExercise(InExercise? e, string lessonTitle)
    {
        if (e is null) return null;
        var lang = Clean(e.Language).ToLowerInvariant() switch
        {
            "" => "javascript",
            "js" => "javascript",
            "ts" => "typescript",
            "c#" or "cs" => "csharp",
            "react" or "tsx" => "jsx",
            var other => other,
        };
        var checks = new List<ExerciseCheck>();
        foreach (var k in e.Checks ?? [])
        {
            var type = Clean(k.Type).ToLowerInvariant();
            if (!CheckTypes.Contains(type)) throw new HostException($"Lesson \"{lessonTitle}\": unknown check type \"{k.Type}\" (use includes, notIncludes, regex or js).");
            // regex patterns are JavaScript regexes, run by the UI; an invalid one simply fails its check
            checks.Add(new ExerciseCheck(type == "notincludes" ? "notIncludes" : type, string.IsNullOrWhiteSpace(k.Message) ? "Check" : k.Message!.Trim(),
                k.Value ?? "", k.Pattern ?? "", k.Flags ?? "", k.Code ?? ""));
        }
        return new Exercise
        {
            Language = lang,
            Instructions = (e.Instructions ?? "").Trim(),
            Starter = e.Starter ?? "",
            Solution = e.Solution ?? "",
            Hint = (e.Hint ?? "").Trim(),
            Html = e.Html ?? "",
            Preview = Clean(e.Preview).ToLowerInvariant(),
            Checks = checks,
        };
    }

    private static string UniqueId(string? wanted, string fallback, HashSet<string> taken)
    {
        var id = Slug(string.IsNullOrWhiteSpace(wanted) ? fallback : wanted!);
        var unique = id;
        for (var i = 2; !taken.Add(unique); i++) unique = $"{id}-{i}";
        return unique;
    }

    public static string Slug(string s)
    {
        var norm = s.Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder();
        foreach (var ch in norm)
        {
            if (char.IsLetterOrDigit(ch) && ch < 128) sb.Append(char.ToLowerInvariant(ch));
            else if (sb.Length > 0 && sb[^1] != '-' && (char.IsWhiteSpace(ch) || ch is '-' or '_' or '.' or '/')) sb.Append('-');
        }
        var slug = sb.ToString().Trim('-');
        if (slug.Length > 60) slug = slug[..60].Trim('-');
        return slug.Length == 0 ? "course" : slug;
    }

    private static string Clean(string? s) => (s ?? "").Trim();

    [GeneratedRegex(@"```(?:json)?\s*([\s\S]*?)```")]
    private static partial Regex FenceRegex();
}

// ------------------------------------------------------------------ storage

/// <summary>
/// %APPDATA%\Junio.r\courses\{id}.json for imported courses and progress.json for every course (built-in ones too:
/// those ship inside the app and only their progress is stored here).
/// </summary>
public sealed class CourseStore(string dataDir)
{
    private readonly string _root = Path.Combine(dataDir, "courses");
    private readonly Lock _gate = new();

    private string File(string id)
    {
        if (string.IsNullOrWhiteSpace(id) || id.Any(c => !(char.IsAsciiLetterOrDigit(c) || c is '-' or '_')))
            throw new HostException("Invalid course id.");
        return Path.Combine(_root, id + ".json");
    }

    private string ProgressFile => Path.Combine(_root, "progress.json");

    public IReadOnlyList<CourseSummary> List()
    {
        if (!Directory.Exists(_root)) return [];
        var list = new List<CourseSummary>();
        foreach (var f in Directory.EnumerateFiles(_root, "*.json"))
        {
            if (Path.GetFileName(f) == "progress.json") continue;
            try
            {
                var c = JsonSerializer.Deserialize<Course>(System.IO.File.ReadAllText(f), Json.Options);
                if (c is not null)
                    list.Add(new CourseSummary(c.Id, c.Title, c.Description, c.Level, c.Tags, c.Modules.Count, c.Modules.Sum(m => m.Lessons.Count), c.ImportedAt));
            }
            catch (JsonException)
            {
                // a broken file is skipped instead of breaking the library
            }
        }
        return [.. list.OrderByDescending(c => c.ImportedAt)];
    }

    public Course Get(string id)
    {
        var f = File(id);
        if (!System.IO.File.Exists(f)) throw new HostException("Course not found.");
        return JsonSerializer.Deserialize<Course>(System.IO.File.ReadAllText(f), Json.Options) ?? throw new HostException("Course not found.");
    }

    /// <summary>Saves an imported course. Re-importing the same course id replaces it and keeps the progress.</summary>
    public Course Save(Course c)
    {
        Directory.CreateDirectory(_root);
        WriteAtomic(File(c.Id), JsonSerializer.Serialize(c, Json.Options));
        return c;
    }

    public void Delete(string id)
    {
        var f = File(id);
        if (System.IO.File.Exists(f)) System.IO.File.Delete(f);
        lock (_gate)
        {
            var all = LoadProgress();
            if (all.Remove(id)) WriteAtomic(ProgressFile, JsonSerializer.Serialize(all, Json.Options));
        }
    }

    public CourseProgress Progress(string courseId)
    {
        _ = File(courseId); // validates the id
        lock (_gate) return LoadProgress().GetValueOrDefault(courseId) ?? new CourseProgress();
    }

    public CourseProgress SaveLesson(string courseId, string lessonId, string? code, bool? done)
    {
        _ = File(courseId);
        if (string.IsNullOrWhiteSpace(lessonId) || lessonId.Length > 120) throw new HostException("Invalid lesson id.");
        if (code is { Length: > 512 * 1024 }) throw new HostException("The code is too large to save.");
        lock (_gate)
        {
            var all = LoadProgress();
            var p = all.GetValueOrDefault(courseId) ?? new CourseProgress();
            var old = p.Lessons.GetValueOrDefault(lessonId);
            var lessons = new Dictionary<string, LessonProgress>(p.Lessons)
            {
                [lessonId] = new LessonProgress(done ?? old?.Done ?? false, code ?? old?.Code, DateTimeOffset.Now),
            };
            var next = p with { Lessons = lessons, LastLessonId = lessonId };
            all[courseId] = next;
            Directory.CreateDirectory(_root);
            WriteAtomic(ProgressFile, JsonSerializer.Serialize(all, Json.Options));
            return next;
        }
    }

    /// <summary>Done-lesson count per course, for the library cards.</summary>
    public Dictionary<string, int> DoneCounts()
    {
        lock (_gate) return LoadProgress().ToDictionary(kv => kv.Key, kv => kv.Value.Lessons.Values.Count(l => l.Done));
    }

    private Dictionary<string, CourseProgress> LoadProgress()
    {
        try
        {
            return System.IO.File.Exists(ProgressFile)
                ? JsonSerializer.Deserialize<Dictionary<string, CourseProgress>>(System.IO.File.ReadAllText(ProgressFile), Json.Options) ?? new()
                : new();
        }
        catch (JsonException)
        {
            return new();
        }
    }

    private static void WriteAtomic(string path, string text)
    {
        var tmp = path + ".tmp";
        System.IO.File.WriteAllText(tmp, text);
        System.IO.File.Move(tmp, path, overwrite: true);
    }
}
