using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Junior.Core;

/// <summary>
/// Minimal Gemini API client (REST, v1beta generateContent) with structured JSON output.
/// The .NET core has no NuGet dependencies, so it talks to the same endpoint the official SDKs use:
///   POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
///   header x-goog-api-key, generationConfig.responseMimeType = "application/json" + responseSchema.
/// The equivalent call with the official TypeScript SDK (@google/genai) is in docs/gemini.md.
/// </summary>
public sealed class GeminiClient(HttpClient http)
{
    private const string Endpoint = "https://generativelanguage.googleapis.com/v1beta/models/";

    /// <summary>
    /// Sends a prompt and deserializes the model's JSON answer into <typeparamref name="T"/>.
    /// <paramref name="schema"/> is an OpenAPI-subset schema (types OBJECT/ARRAY/STRING/INTEGER/BOOLEAN) that the model must follow.
    /// </summary>
    public async Task<T> GenerateJsonAsync<T>(string apiKey, string model, string systemInstruction, string prompt, JsonObject schema,
        double temperature = 0.4, int maxOutputTokens = 8192, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(apiKey))
            throw new HostException("Add your Gemini API key in Settings (or set GEMINI_API_KEY). Get one at aistudio.google.com/apikey.");

        var body = new JsonObject
        {
            ["systemInstruction"] = new JsonObject { ["parts"] = new JsonArray(new JsonObject { ["text"] = systemInstruction }) },
            ["contents"] = new JsonArray(new JsonObject
            {
                ["role"] = "user",
                ["parts"] = new JsonArray(new JsonObject { ["text"] = prompt }),
            }),
            ["generationConfig"] = new JsonObject
            {
                ["temperature"] = temperature,
                ["responseMimeType"] = "application/json",
                ["responseSchema"] = schema.DeepClone(), // schemas are shared statics; a JsonNode can only have one parent
                ["maxOutputTokens"] = maxOutputTokens,
                // Thinking tokens count against the free quota. Structured extraction doesn't need deep reasoning.
                // ("minimal" is only accepted by Flash-Lite models; 3.8 Flash's lowest level is "low".)
                ["thinkingConfig"] = new JsonObject { ["thinkingLevel"] = model.Contains("lite", StringComparison.OrdinalIgnoreCase) ? "minimal" : "low" },
            },
        };

        for (var attempt = 1; ; attempt++)
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, $"{Endpoint}{Uri.EscapeDataString(model)}:generateContent")
            {
                Content = JsonContent.Create(body),
            };
            req.Headers.Add("x-goog-api-key", apiKey);
            using var res = await http.SendAsync(req, ct);
            var text = await res.Content.ReadAsStringAsync(ct);

            // Waiting/backoff for 503 and 429 is AiClient's job (it paces every request and reports the wait).
            if (res.StatusCode is HttpStatusCode.ServiceUnavailable or HttpStatusCode.InternalServerError)
                throw new AiOverloadedException(ErrorMessage(HttpStatusCode.ServiceUnavailable, text, model));
            if (res.StatusCode == HttpStatusCode.TooManyRequests && !text.Contains("PerDay", StringComparison.OrdinalIgnoreCase))
                throw new AiRateLimitedException(ErrorMessage(res.StatusCode, text, model));
            if (!res.IsSuccessStatusCode) throw new HostException(ErrorMessage(res.StatusCode, text, model));

            var root = JsonNode.Parse(text);
            var candidate = root?["candidates"]?[0];
            var finish = (string?)candidate?["finishReason"];
            var answer = (string?)candidate?["content"]?["parts"]?[0]?["text"];
            if (string.IsNullOrWhiteSpace(answer))
                throw new HostException(finish is "SAFETY" or "RECITATION"
                    ? $"Gemini declined to answer ({finish}). Try another repository or rephrase."
                    : "Gemini returned an empty answer. Try again.");
            if (finish == "MAX_TOKENS")
                throw new HostException("The answer was cut off (too long). Try again or pick a bigger model in Settings.");
            try
            {
                return JsonSerializer.Deserialize<T>(answer, Json.Options) ?? throw new JsonException("null");
            }
            catch (JsonException ex)
            {
                if (attempt < 2) continue; // structured output is reliable; one retry covers rare glitches
                throw new HostException("Gemini answered in an unexpected format. Try again.", ex);
            }
        }
    }

    private static string ErrorMessage(HttpStatusCode code, string body, string model)
    {
        string msg;
        try { msg = (string?)JsonNode.Parse(body)?["error"]?["message"] ?? body; }
        catch (JsonException) { msg = body; }
        return code switch
        {
            HttpStatusCode.BadRequest when msg.Contains("API key", StringComparison.OrdinalIgnoreCase) => "Your Gemini API key is invalid. Check it in Settings.",
            HttpStatusCode.Forbidden => "Your Gemini API key doesn't have access to this model or project.",
            HttpStatusCode.NotFound => $"The model \"{model}\" doesn't exist or was retired. Pick another one in Settings.",
            HttpStatusCode.TooManyRequests when body.Contains("PerDay", StringComparison.OrdinalIgnoreCase) =>
                "Today's free Gemini quota for this model is used up. Pick another Gemini model or switch to Claude in Settings.",
            HttpStatusCode.TooManyRequests => "Gemini free quota exceeded. Wait a minute, pick a Flash-Lite model, or switch to Claude in Settings.",
            HttpStatusCode.ServiceUnavailable => $"Gemini ({model}) is overloaded right now. Try again in a minute or switch model/provider in Settings.",
            _ => $"Gemini error ({(int)code}): {msg}",
        };
    }

    // ---------------------------------------------------------------- schema helpers (OpenAPI subset)

    public static JsonObject Str(string? description = null) => Describe(new JsonObject { ["type"] = "STRING" }, description);
    public static JsonObject Int(string? description = null) => Describe(new JsonObject { ["type"] = "INTEGER" }, description);
    public static JsonObject Bool(string? description = null) => Describe(new JsonObject { ["type"] = "BOOLEAN" }, description);
    public static JsonObject Enum(params string[] values) => new() { ["type"] = "STRING", ["enum"] = new JsonArray([.. values.Select(v => (JsonNode)v)]) };
    public static JsonObject Arr(JsonObject items, string? description = null) => Describe(new JsonObject { ["type"] = "ARRAY", ["items"] = items }, description);

    public static JsonObject Obj(params (string Name, JsonObject Schema, bool Required)[] props)
    {
        var p = new JsonObject();
        foreach (var (n, s, _) in props) p[n] = s;
        return new JsonObject
        {
            ["type"] = "OBJECT",
            ["properties"] = p,
            ["required"] = new JsonArray([.. props.Where(x => x.Required).Select(x => (JsonNode)x.Name)]),
            ["propertyOrdering"] = new JsonArray([.. props.Select(x => (JsonNode)x.Name)]),
        };
    }

    private static JsonObject Describe(JsonObject o, string? d)
    {
        if (d is not null) o["description"] = d;
        return o;
    }
}
