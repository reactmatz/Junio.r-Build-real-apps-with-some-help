using System.Windows;

namespace Junior.Desktop;

public partial class App : Application
{
    // Single instance: two copies would fight over the same port and project files.
    private static Mutex? _mutex;

    protected override void OnStartup(StartupEventArgs e)
    {
        _mutex = new Mutex(true, @"Local\Junior.SingleInstance", out var isFirst);
        if (!isFirst)
        {
            MessageBox.Show("Junio.r is already running.", "Junio.r", MessageBoxButton.OK, MessageBoxImage.Information);
            Shutdown();
            return;
        }
        base.OnStartup(e);
        new MainWindow().Show();
    }

    protected override void OnExit(ExitEventArgs e)
    {
        _mutex?.Dispose();
        base.OnExit(e);
    }
}
