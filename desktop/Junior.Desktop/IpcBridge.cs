using System.Text.Json;
using System.Windows.Threading;
using Junior.Core;
using Microsoft.Web.WebView2.Core;

namespace Junior.Desktop;

/// <summary>
/// WebView2 transport for <see cref="CommandRouter"/> (the browser/phone transport is <see cref="CompanionServer"/>).
/// JS → .NET: <c>{ id, cmd, args }</c>. .NET → JS: <c>{ type: "response", id, ok, result | error }</c> or <c>{ type: "event", event, payload }</c>.
/// </summary>
public sealed class IpcBridge : IDisposable
{
    private sealed record Request(int Id, string Cmd, JsonElement Args);

    private readonly CoreWebView2 _web;
    private readonly CommandRouter _router;
    private readonly Dispatcher _ui;
    private readonly IWindowControls _window;

    public IpcBridge(CoreWebView2 web, CommandRouter router, Dispatcher ui, IWindowControls window)
    {
        _web = web;
        _router = router;
        _ui = ui;
        _window = window;
        _web.WebMessageReceived += OnMessage;
        _router.Event += OnEvent;
    }

    private void OnEvent(string name, object payload) => Emit(name, payload);

    public void Emit(string name, object payload) => Post(new { type = "event", @event = name, payload });

    private object HandleWindow(string cmd)
    {
        switch (cmd)
        {
            case "window_drag": _window.BeginDrag(); break;
            case "window_minimize": _window.Minimize(); break;
            case "window_toggle_maximize": _window.ToggleMaximize(); break;
            case "window_close": _window.CloseWindow(); break;
        }
        return new { maximized = _window.IsMaximized };
    }

    private async void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        Request? req;
        try
        {
            req = JsonSerializer.Deserialize<Request>(e.WebMessageAsJson, Json.Options);
        }
        catch (JsonException)
        {
            return;
        }
        if (req is null) return;
        try
        {
            var result = req.Cmd.StartsWith("window_", StringComparison.Ordinal)
                ? HandleWindow(req.Cmd)
                : await Task.Run(() => _router.HandleAsync(req.Cmd, req.Args, remote: false)); // off the UI thread
            Post(new { type = "response", id = req.Id, ok = true, result });
        }
        catch (Exception ex)
        {
            var error = ex is HostException ? ex.Message : $"Unexpected error: {ex.Message}";
            Post(new { type = "response", id = req.Id, ok = false, error });
        }
    }

    /// <summary>Serializes on the caller thread, posts on the UI thread (WebView2 requirement).</summary>
    private void Post(object message)
    {
        var json = JsonSerializer.Serialize(message, Json.Options);
        _ui.InvokeAsync(() =>
        {
            try
            {
                _web.PostWebMessageAsJson(json);
            }
            catch (InvalidOperationException)
            {
                // WebView already closed
            }
        });
    }

    public void Dispose()
    {
        _web.WebMessageReceived -= OnMessage;
        _router.Event -= OnEvent;
    }
}
