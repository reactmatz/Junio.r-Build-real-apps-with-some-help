using System.ComponentModel;
using System.IO;
using System.Windows;
using Microsoft.Web.WebView2.Core;
using Junior.Core;

namespace Junior.Desktop;

public partial class MainWindow : Window, IWindowControls
{
    private const string VirtualHost = "junior.app";

    private readonly ConfigStore _store = new();
    private readonly CommandRouter _router;
    private IpcBridge? _bridge;

    public MainWindow()
    {
        InitializeComponent();
        _router = new CommandRouter(_store, Path.Combine(AppContext.BaseDirectory, "wwwroot"));
        Task.Run(_router.StartCompanion); // "Open in browser" + phone companion, off the UI thread
        WebView.DefaultBackgroundColor = System.Drawing.Color.FromArgb(11, 12, 14);
        FitToScreen();
        SourceInitialized += (_, _) => WindowFrame.Style(this);
        StateChanged += (_, _) =>
        {
            WebView.Margin = WindowFrame.ContentMargin(this);
            _bridge?.Emit("window", new { maximized = IsMaximized });
        };
        WebView.Margin = WindowFrame.ContentMargin(this);
        Loaded += async (_, _) => await InitializeWebViewAsync();
        Closing += OnClosing;
    }

    private async Task InitializeWebViewAsync()
    {
        try
        {
            // Keep WebView2 cache in %APPDATA% (the install folder may be read-only).
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(_store.DataDir, "WebView2"));
            await WebView.EnsureCoreWebView2Async(env);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            MessageBox.Show("Microsoft Edge WebView2 Runtime is required.\nInstall it from https://go.microsoft.com/fwlink/p/?LinkId=2124703",
                "Junio.r", MessageBoxButton.OK, MessageBoxImage.Error);
            Close();
            return;
        }

        var core = WebView.CoreWebView2;
        var devUrl = await DevServerUrlAsync();
        core.Settings.AreDevToolsEnabled = devUrl is not null;
        core.Settings.AreDefaultContextMenusEnabled = devUrl is not null;
        core.Settings.IsZoomControlEnabled = false;
        core.Settings.IsStatusBarEnabled = false;

        _bridge = new IpcBridge(core, _router, Dispatcher, this);

        // target="_blank" links (GitHub, docs…) open in the user's browser, not in a bare WebView popup.
        core.NewWindowRequested += (_, e) =>
        {
            e.Handled = true;
            if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp))
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
        };

        if (devUrl is not null)
        {
            core.Navigate(devUrl); // Vite dev server with hot reload
        }
        else
        {
            var www = Path.Combine(AppContext.BaseDirectory, "wwwroot");
            core.SetVirtualHostNameToFolderMapping(VirtualHost, www, CoreWebView2HostResourceAccessKind.Deny);
            core.Navigate($"https://{VirtualHost}/index.html");
        }
    }

    // ------------------------------------------------------------------ custom title bar (IWindowControls)

    public bool IsMaximized => WindowState == WindowState.Maximized;

    public void Minimize() => WindowState = WindowState.Minimized;

    public void ToggleMaximize() => WindowState = IsMaximized ? WindowState.Normal : WindowState.Maximized;

    public void CloseWindow() => Close();

    public void BeginDrag() => WindowFrame.Drag(this);

    /// <summary>
    /// The layout is designed for 1440×900 (DIPs). Use that when it fits the work area,
    /// otherwise shrink to 94% of the screen, or maximize on small/high-scaling displays.
    /// </summary>
    private void FitToScreen()
    {
        var area = SystemParameters.WorkArea; // already in DIPs, so Windows scaling is accounted for
        if (area.Width < MinWidth + 40 || area.Height < MinHeight + 40)
        {
            MinWidth = Math.Min(MinWidth, area.Width);
            MinHeight = Math.Min(MinHeight, area.Height);
            WindowState = WindowState.Maximized;
            return;
        }
        Width = Math.Min(Width, area.Width * 0.94);
        Height = Math.Min(Height, area.Height * 0.94);
    }

    /// <summary>
    /// JUNIOR_DEV_URL wins. Debug builds use the Vite dev server when it is running,
    /// otherwise they fall back to the bundled wwwroot like Release.
    /// </summary>
    private static async Task<string?> DevServerUrlAsync()
    {
        var env = Environment.GetEnvironmentVariable("JUNIOR_DEV_URL");
        if (!string.IsNullOrWhiteSpace(env)) return env;
#if DEBUG
        const string vite = "http://localhost:1430";
        // `npm run desktop` passes --dev: wait for Vite (a cold start after `npm install` can take a while)
        // instead of silently falling back to an old build in dist/.
        var waitForVite = Array.IndexOf(Environment.GetCommandLineArgs(), "--dev") >= 0;
        var deadline = DateTime.UtcNow + (waitForVite ? TimeSpan.FromSeconds(60) : TimeSpan.Zero);
        using var http = new System.Net.Http.HttpClient { Timeout = TimeSpan.FromMilliseconds(700) };
        while (true)
        {
            try
            {
                await http.GetAsync(vite);
                return vite;
            }
            catch (Exception ex) when (ex is System.Net.Http.HttpRequestException or TaskCanceledException)
            {
                if (DateTime.UtcNow >= deadline) return null;
                await Task.Delay(500);
            }
        }
#else
        return await Task.FromResult<string?>(null);
#endif
    }

    private void OnClosing(object? sender, CancelEventArgs e)
    {
        _bridge?.Dispose();
        _router.Dispose(); // stops the companion server and any running command
    }
}
