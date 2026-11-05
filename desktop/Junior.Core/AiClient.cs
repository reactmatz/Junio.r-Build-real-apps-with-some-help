using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Junior.Core;

/// <summary>Which provider/model/key a call uses. Built from <see cref="AppConfig.Target"/>.</summary>
public sealed record AiTarget(string Provider, string ApiKey, string Model, string? FallbackModel = null)
{
    public bool IsClaude => Provider == AiProviders.Claude;
}

public static class AiProviders
{
    public const string Gemini = "gemini";
    public const string Claude = "claude";
}

/// <summary>
/// Provider-neutral structured-output call used by Modules A/B and the mentor. Schemas are written once with the
/// <see cref="GeminiClient"/> helpers (OpenAPI subset) and converted to JSON Schema for Claude.
/// When the primary model is overloaded (503/529) it retries once on the fallback model.
/// </summary>
public sealed class AiClient(GeminiClient gemini, ClaudeClient claude)
{
    public async Task<T> GenerateJsonAsync<T>(AiTarget target, string system, string prompt, JsonObject schema,
        double temperature, int maxOutputTokens, CancellationToken ct = default)
    {
        try
        {
            return await Call<T>(target, target.Model, system, prompt, schema, temperature, maxOutputTokens, ct);
        }
        catch (AiOverloadedException) when (target.FallbackModel is { Length: > 0 } fb && fb != target.Model)
        {
            return await Call<T>(target, fb, system, prompt, schema, temperature, maxOutputTokens, ct);
        }
    }

    private Task<T> Call<T>(AiTarget t, string model, string system, string prompt, JsonObject schema, double temperature, int max, CancellationToken ct) =>
        t.IsClaude
            ? claude.GenerateJsonAsync<T>(t.ApiKey, model, system, prompt, schema, temperature, max, ct)
            : gemini.GenerateJsonAsync<T>(t.ApiKey, model, system, prompt, schema, temperature, max, ct);
}

/// <summary>
/// Minimal Anthropic Messages API client (REST, no SDK). Structured output is obtained by forcing a single tool call:
/// the tool's input_schema is the JSON schema, and tool_choice makes Claude answer only through it.
///   POST https://api.anthropic.com/v1/messages   headers: x-api-key, anthropic-version: 2023-06-01
/// </summary>
public sealed class ClaudeClient(HttpClient http)
{
    private const string Endpoint = "https://api.anthropic.com/v1/messages";
    private const string ToolName = "submit";

    public async Task<T> GenerateJsonAsync<T>(string apiKey, string model, string system, string prompt, JsonObject schema,
        double temperature = 0.4, int maxTokens = 8192, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(apiKey))
            throw new HostException("Add your Anthropic API key in Settings (or set ANTHROPIC_API_KEY). Get one at console.anthropic.com.");

        var body = new JsonObject
        {
            ["model"] = model,
            ["max_tokens"] = maxTokens,
            ["temperature"] = temperature,
            ["system"] = system,
            ["tools"] = new JsonArray(new JsonObject
            {
                ["name"] = ToolName,
                ["description"] = "Return the result. Always answer by calling this tool.",
                ["input_schema"] = ToJsonSchema(schema),
            }),
            ["tool_choice"] = new JsonObject { ["type"] = "tool", ["name"] = ToolName },
            ["messages"] = new JsonArray(new JsonObject { ["role"] = "user", ["content"] = prompt }),
        };

        for (var attempt = 1; ; attempt++)
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, Endpoint) { Content = JsonContent.Create(body) };
            req.Headers.Add("x-api-key", apiKey);
            req.Headers.Add("anthropic-version", "2023-06-01");
            using var res = await http.SendAsync(req, ct);
            var text = await res.Content.ReadAsStringAsync(ct);

            var overloaded = (int)res.StatusCode is 529 or 503;
            if ((overloaded || res.StatusCode == HttpStatusCode.TooManyRequests) && attempt < 3)
            {
                await Task.Delay(TimeSpan.FromSeconds(4 * attempt), ct);
                continue;
            }
            if (overloaded) throw new AiOverloadedException(ErrorMessage(res.StatusCode, text, model));
            if (!res.IsSuccessStatusCode) throw new HostException(ErrorMessage(res.StatusCode, text, model));

            var root = JsonNode.Parse(text);
            if ((string?)root?["stop_reason"] == "max_tokens")
                throw new HostException("The answer was cut off (too long). Try again or pick a bigger model in Settings.");
            var input = root?["content"]?.AsArray().FirstOrDefault(c => (string?)c?["type"] == "tool_use")?["input"];
            if (input is null) throw new HostException("Claude returned an empty answer. Try again.");
            try
            {
                return input.Deserialize<T>(Json.Options) ?? throw new JsonException("null");
            }
            catch (JsonException ex)
            {
                if (attempt < 2) continue;
                throw new HostException("Claude answered in an unexpected format. Try again.", ex);
            }
        }
    }

    private static string ErrorMessage(HttpStatusCode code, string body, string model)
    {
        string msg;
        try { msg = (string?)JsonNode.Parse(body)?["error"]?["message"] ?? body; }
        catch (JsonException) { msg = body; }
        return (int)code switch
        {
            401 => "Your Anthropic API key is invalid. Check it in Settings.",
            403 => "Your Anthropic API key doesn't have access to this model.",
            404 => $"The model \"{model}\" doesn't exist. Pick another one in Settings.",
            429 => "Claude rate limit reached. Wait a minute and try again.",
            400 when msg.Contains("credit", StringComparison.OrdinalIgnoreCase) => "Your Anthropic account has no credits left. Add credits at console.anthropic.com.",
            529 or 503 => $"Claude ({model}) is overloaded right now. Try again in a minute.",
            _ => $"Claude error ({(int)code}): {msg}",
        };
    }

    /// <summary>Gemini's OpenAPI subset (OBJECT/STRING…, propertyOrdering) → standard JSON Schema.</summary>
    public static JsonObject ToJsonSchema(JsonObject s)
    {
        var o = new JsonObject();
        foreach (var (k, v) in s)
        {
            switch (k)
            {
                case "propertyOrdering": break;
                case "type": o["type"] = ((string?)v)?.ToLowerInvariant(); break;
                case "items": o["items"] = ToJsonSchema(v!.AsObject()); break;
                case "properties":
                    var p = new JsonObject();
                    foreach (var (pk, pv) in v!.AsObject()) p[pk] = ToJsonSchema(pv!.AsObject());
                    o["properties"] = p;
                    break;
                default: o[k] = v?.DeepClone(); break;
            }
        }
        return o;
    }
}
