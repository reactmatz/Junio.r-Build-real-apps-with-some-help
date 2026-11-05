using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;

namespace Junior.Desktop;

/// <summary>Window actions the web UI can ask for (custom title bar).</summary>
public interface IWindowControls
{
    bool IsMaximized { get; }
    void Minimize();
    void ToggleMaximize();
    void CloseWindow();
    /// <summary>Starts a native window drag, as if the user pressed on a title bar.</summary>
    void BeginDrag();
}

/// <summary>Win32/DWM helpers for the borderless window.</summary>
internal static partial class WindowFrame
{
    private const int WM_NCLBUTTONDOWN = 0x00A1;
    private const int HTCAPTION = 2;
    private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
    private const int DWMWA_BORDER_COLOR = 34;
    private const int DWMWCP_ROUND = 2;

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool ReleaseCapture();

    [LibraryImport("user32.dll", EntryPoint = "SendMessageW")]
    private static partial IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

    [LibraryImport("dwmapi.dll")]
    private static partial int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

    /// <summary>Windows 11: rounded corners and a border in the app's own dark tone (ignored on Windows 10).</summary>
    public static void Style(Window window)
    {
        var hwnd = new WindowInteropHelper(window).Handle;
        if (hwnd == IntPtr.Zero) return;
        var corner = DWMWCP_ROUND;
        _ = DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, ref corner, sizeof(int));
        var border = 0x002F2824; // COLORREF 0x00BBGGRR → #24282F
        _ = DwmSetWindowAttribute(hwnd, DWMWA_BORDER_COLOR, ref border, sizeof(int));
    }

    public static void Drag(Window window)
    {
        var hwnd = new WindowInteropHelper(window).Handle;
        if (hwnd == IntPtr.Zero) return;
        ReleaseCapture();
        SendMessage(hwnd, WM_NCLBUTTONDOWN, HTCAPTION, IntPtr.Zero);
    }

    /// <summary>
    /// A maximized borderless window spills past the screen by the resize border; pad it back in.
    /// Normal state keeps a thin free strip around the WebView so the edges can be dragged to resize.
    /// </summary>
    public static Thickness ContentMargin(Window window)
    {
        if (window.WindowState != WindowState.Maximized) return new Thickness(4);
        var b = SystemParameters.WindowResizeBorderThickness;
        return new Thickness(b.Left + 4, b.Top + 4, b.Right + 4, b.Bottom + 4);
    }
}
