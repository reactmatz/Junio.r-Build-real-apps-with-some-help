using System.Text;
using System.Text.Json;

namespace Junior.Core;

// ------------------------------------------------------------------ model (docs/quiz-format.md)

public sealed record Deck
{
    public required string Id { get; init; }
    public required string Title { get; init; }
    public string Description { get; init; } = "";
    public IReadOnlyList<string> Tags { get; init; } = [];
    public required IReadOnlyList<QuizCard> Cards { get; init; }
    public DateTimeOffset ImportedAt { get; init; } = DateTimeOffset.Now;
}

/// <summary>
/// "flip": a flashcard (front, back). "choice": a multiple-choice question (front, options, answer index, explanation).
/// </summary>
public sealed record QuizCard(string Id, string Type, string Topic, string Front, string Back, IReadOnlyList<string> Options, int Answer, string Explanation);

public sealed record DeckSummary(string Id, string Title, string Description, IReadOnlyList<string> Tags, int Cards, DateTimeOffset ImportedAt);

/// <summary>A note the user wrote on a card (their own words, or an AI answer they pasted).</summary>
public sealed record CardNote(string Text, DateTimeOffset UpdatedAt);

/// <summary>Spaced repetition state of one card: Leitner box 1..5 and when it is due again.</summary>
public sealed record CardState(int Box, DateTimeOffset Due, int Right, int Wrong);

// ------------------------------------------------------------------ import

/// <summary>Reads a quiz deck JSON written by a person or by any AI. Lenient, like the course import.</summary>
public static class QuizImport
{
    private const int MaxBytes = 4 * 1024 * 1024;
    private const int MaxCards = 2000;

    private sealed record InCard(
        string? Id, string? Type, string? Topic, string? Front, string? Question, string? Back,
        List<string>? Options, JsonElement? Answer, string? Explanation);

    private sealed record InDeck(string? Id, string? Title, string? Description, List<string>? Tags, List<InCard>? Cards);

    public static Deck Parse(string json)
    {
        if (string.IsNullOrWhiteSpace(json)) throw new HostException("The file is empty.");
        if (Encoding.UTF8.GetByteCount(json) > MaxBytes) throw new HostException("The quiz file is larger than 4 MB.");
        json = JsonText.Unwrap(json);

        InDeck d;
        try
        {
            d = JsonSerializer.Deserialize<InDeck>(json, new JsonSerializerOptions(Json.Options)
            {
                ReadCommentHandling = JsonCommentHandling.Skip,
                AllowTrailingCommas = true,
            }) ?? throw new HostException("The file has no quiz.");
        }
        catch (JsonException e)
        {
            throw new HostException($"This is not a valid quiz JSON (line {e.LineNumber + 1}): {e.Message.Split('.')[0]}.");
        }

        var title = Clean(d.Title);
        if (title.Length == 0) throw new HostException("The quiz needs a \"title\".");
        if (d.Cards is not { Count: > 0 })
            throw new HostException("The quiz needs at least one card in \"cards\". (A course file goes in the Learn tab.)");
        if (d.Cards.Count > MaxCards) throw new HostException($"A quiz can have up to {MaxCards} cards.");

        var ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var cards = new List<QuizCard>();
        for (var i = 0; i < d.Cards.Count; i++)
        {
            var c = d.Cards[i];
            var n = i + 1;
            var front = FirstText(c.Front, c.Question);
            if (front.Length == 0) throw new HostException($"Card {n}: needs a \"front\" (the question).");

            var options = (c.Options ?? []).Select(o => (o ?? "").Trim()).Where(o => o.Length > 0).ToList();
            var type = Clean(c.Type).ToLowerInvariant() switch
            {
                "choice" or "multiple-choice" or "multiplechoice" or "quiz" => "choice",
                "flip" or "flashcard" or "card" => "flip",
                "" => options.Count >= 2 ? "choice" : "flip",
                var other => throw new HostException($"Card {n}: unknown type \"{other}\" (use flip or choice)."),
            };

            var id = UniqueId(c.Id, $"card-{n}", ids);
            var topic = Clean(c.Topic);
            var explanation = (c.Explanation ?? "").Trim();

            if (type == "choice")
            {
                if (options.Count is < 2 or > 6) throw new HostException($"Card {n}: a choice card needs 2 to 6 \"options\".");
                cards.Add(new QuizCard(id, type, topic, front, "", options, AnswerIndex(c.Answer, options, n), explanation));
            }
            else
            {
                // "back" is the answer; a plain-text "answer" is accepted too
                string? answerText = c.Answer is JsonElement { ValueKind: JsonValueKind.String } a ? a.GetString() : null;
                var back = FirstText(c.Back, answerText);
                if (back.Length == 0) throw new HostException($"Card {n}: a flip card needs a \"back\" (the answer).");
                cards.Add(new QuizCard(id, type, topic, front, back, [], 0, explanation));
            }
        }

        return new Deck
        {
            Id = CourseImport.Slug(string.IsNullOrWhiteSpace(d.Id) ? title : d.Id!),
            Title = title,
            Description = (d.Description ?? "").Trim(),
            Tags = (d.Tags ?? []).Select(Clean).Where(t => t.Length > 0).Distinct().Take(12).ToList(),
            Cards = cards,
        };
    }

    /// <summary>"answer" is the 0-based index of the right option; the option's exact text is accepted too.</summary>
    private static int AnswerIndex(JsonElement? answer, List<string> options, int n)
    {
        if (answer is JsonElement { ValueKind: JsonValueKind.Number } num && num.TryGetInt32(out var i))
        {
            if (i >= 0 && i < options.Count) return i;
            throw new HostException($"Card {n}: \"answer\" is {i}, but the options go from 0 to {options.Count - 1}.");
        }
        if (answer is JsonElement { ValueKind: JsonValueKind.String } str)
        {
            var text = (str.GetString() ?? "").Trim();
            var at = options.FindIndex(o => string.Equals(o, text, StringComparison.OrdinalIgnoreCase));
            if (at >= 0) return at;
            if (int.TryParse(text, out var parsed) && parsed >= 0 && parsed < options.Count) return parsed;
            if (text.Length == 1)
            {
                var letter = char.ToUpperInvariant(text[0]) - 'A'; // "B" → 1
                if (letter >= 0 && letter < options.Count) return letter;
            }
        }
        throw new HostException($"Card {n}: a choice card needs \"answer\": the 0-based index of the right option.");
    }

    private static string UniqueId(string? wanted, string fallback, HashSet<string> taken)
    {
        var id = CourseImport.Slug(string.IsNullOrWhiteSpace(wanted) ? fallback : wanted!);
        var unique = id;
        for (var i = 2; !taken.Add(unique); i++) unique = $"{id}-{i}";
        return unique;
    }

    private static string FirstText(params string?[] values) => values.Select(v => (v ?? "").Trim()).FirstOrDefault(v => v.Length > 0) ?? "";

    private static string Clean(string? s) => (s ?? "").Trim();
}

// ------------------------------------------------------------------ storage

/// <summary>%APPDATA%\Junio.r\quizzes\{id}.json for imported decks and progress.json for every card's review state.</summary>
public sealed class QuizStore(string dataDir)
{
    private readonly string _root = Path.Combine(dataDir, "quizzes");
    private readonly Lock _gate = new();

    private string File(string id)
    {
        if (string.IsNullOrWhiteSpace(id) || id.Any(c => !(char.IsAsciiLetterOrDigit(c) || c is '-' or '_')))
            throw new HostException("Invalid quiz id.");
        return Path.Combine(_root, id + ".json");
    }

    private string ProgressFile => Path.Combine(_root, "progress.json");
    private string NotesFile => Path.Combine(_root, "notes.json"); // kept when a deck is re-imported or its progress reset

    public IReadOnlyList<DeckSummary> List()
    {
        if (!Directory.Exists(_root)) return [];
        var list = new List<DeckSummary>();
        foreach (var f in Directory.EnumerateFiles(_root, "*.json"))
        {
            if (Path.GetFileName(f) is "progress.json" or "notes.json") continue;
            try
            {
                var d = JsonSerializer.Deserialize<Deck>(System.IO.File.ReadAllText(f), Json.Options);
                if (d is not null) list.Add(new DeckSummary(d.Id, d.Title, d.Description, d.Tags, d.Cards.Count, d.ImportedAt));
            }
            catch (JsonException)
            {
                // a broken file is skipped instead of breaking the library
            }
        }
        return [.. list.OrderByDescending(d => d.ImportedAt)];
    }

    public Deck Get(string id)
    {
        var f = File(id);
        if (!System.IO.File.Exists(f)) throw new HostException("Quiz not found.");
        return JsonSerializer.Deserialize<Deck>(System.IO.File.ReadAllText(f), Json.Options) ?? throw new HostException("Quiz not found.");
    }

    /// <summary>Saves an imported deck. Re-importing the same id replaces it; cards that kept their id keep their progress.</summary>
    public Deck Save(Deck d)
    {
        Directory.CreateDirectory(_root);
        WriteAtomic(File(d.Id), JsonSerializer.Serialize(d, Json.Options));
        lock (_gate)
        {
            var all = LoadProgress();
            if (all.TryGetValue(d.Id, out var cards))
            {
                var keep = d.Cards.Select(c => c.Id).ToHashSet();
                foreach (var gone in cards.Keys.Where(k => !keep.Contains(k)).ToList()) cards.Remove(gone);
                WriteAtomic(ProgressFile, JsonSerializer.Serialize(all, Json.Options));
            }
        }
        return d;
    }

    public void Delete(string id)
    {
        var f = File(id);
        if (System.IO.File.Exists(f)) System.IO.File.Delete(f);
        Reset(id);
    }

    /// <summary>Review state of every deck: deck id → card id → state.</summary>
    public Dictionary<string, Dictionary<string, CardState>> Progress()
    {
        lock (_gate) return LoadProgress();
    }

    public CardState SaveCard(string deckId, string cardId, int box, DateTimeOffset due, bool right)
    {
        _ = File(deckId); // validates the id
        if (string.IsNullOrWhiteSpace(cardId) || cardId.Length > 120) throw new HostException("Invalid card id.");
        lock (_gate)
        {
            var all = LoadProgress();
            if (!all.TryGetValue(deckId, out var cards)) all[deckId] = cards = new Dictionary<string, CardState>();
            var old = cards.GetValueOrDefault(cardId);
            var next = new CardState(Math.Clamp(box, 1, 5), due, (old?.Right ?? 0) + (right ? 1 : 0), (old?.Wrong ?? 0) + (right ? 0 : 1));
            cards[cardId] = next;
            Directory.CreateDirectory(_root);
            WriteAtomic(ProgressFile, JsonSerializer.Serialize(all, Json.Options));
            return next;
        }
    }

    /// <summary>Forgets the review state of a deck: every card is new again.</summary>
    public void Reset(string deckId)
    {
        _ = File(deckId);
        lock (_gate)
        {
            var all = LoadProgress();
            if (all.Remove(deckId)) WriteAtomic(ProgressFile, JsonSerializer.Serialize(all, Json.Options));
        }
    }

    /// <summary>The user's own notes on a deck's cards: card id → note.</summary>
    public Dictionary<string, CardNote> Notes(string deckId)
    {
        _ = File(deckId);
        lock (_gate) return LoadNotes().GetValueOrDefault(deckId) ?? new();
    }

    /// <summary>Saves (or, with empty text, deletes) the note of a card.</summary>
    public CardNote? SaveNote(string deckId, string cardId, string text)
    {
        _ = File(deckId);
        if (string.IsNullOrWhiteSpace(cardId) || cardId.Length > 120) throw new HostException("Invalid card id.");
        text = (text ?? "").Trim();
        if (text.Length > 20_000) throw new HostException("A note can have up to 20,000 characters.");
        lock (_gate)
        {
            var all = LoadNotes();
            if (!all.TryGetValue(deckId, out var cards)) all[deckId] = cards = new Dictionary<string, CardNote>();
            CardNote? note = null;
            if (text.Length == 0) cards.Remove(cardId);
            else cards[cardId] = note = new CardNote(text, DateTimeOffset.Now);
            if (cards.Count == 0) all.Remove(deckId);
            Directory.CreateDirectory(_root);
            WriteAtomic(NotesFile, JsonSerializer.Serialize(all, Json.Options));
            return note;
        }
    }

    private Dictionary<string, Dictionary<string, CardNote>> LoadNotes()
    {
        try
        {
            return System.IO.File.Exists(NotesFile)
                ? JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, CardNote>>>(System.IO.File.ReadAllText(NotesFile), Json.Options) ?? new()
                : new();
        }
        catch (JsonException)
        {
            return new();
        }
    }

    private Dictionary<string, Dictionary<string, CardState>> LoadProgress()
    {
        try
        {
            return System.IO.File.Exists(ProgressFile)
                ? JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, CardState>>>(System.IO.File.ReadAllText(ProgressFile), Json.Options) ?? new()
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
