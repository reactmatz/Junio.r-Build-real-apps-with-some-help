namespace Junior.Core;

/// <summary>Helpers for JSON pasted or saved from an AI chat.</summary>
public static class JsonText
{
    /// <summary>
    /// Returns the JSON object in <paramref name="text"/>. Text that already starts with "{" is returned as is, so code
    /// fences inside string values are never touched; otherwise everything before the first "{" and after the last "}"
    /// (a ```json fence, a sentence from the AI) is dropped.
    /// </summary>
    public static string Unwrap(string text)
    {
        var t = text.Trim().TrimStart('﻿');
        if (t.StartsWith('{') || t.StartsWith('[')) return t;
        var start = t.IndexOf('{');
        var end = t.LastIndexOf('}');
        return start >= 0 && end > start ? t[start..(end + 1)] : t;
    }
}
