using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace Junior.Core;

/// <summary>
/// Runs shell commands inside a project's workspace and streams their output (stdout/stderr) line by line.
/// One command at a time; the last lines are kept so the editor and the phone can show the history.
/// (Line-based, not a PTY: interactive full-screen programs like vim are not supported.)
/// </summary>
public sealed class TerminalService : IDisposable
{
    private const int TailSize = 400;
    private readonly Lock _gate = new();
    private readonly LinkedList<TerminalLine> _tail = new();
    private Process? _proc;

    public event Action<TerminalLine>? Line;
    public event Action<bool>? RunningChanged;

    public bool Running { get { lock (_gate) return _proc is { HasExited: false }; } }

    public IReadOnlyList<TerminalLine> Tail(int max = TailSize)
    {
        lock (_gate) return [.. _tail.Skip(Math.Max(0, _tail.Count - max))];
    }

    public void Run(string command, string cwd)
    {
        command = (command ?? "").Trim();
        if (command.Length == 0) return;
        lock (_gate)
        {
            if (_proc is { HasExited: false }) throw new HostException("A command is still running. Stop it first (Ctrl+C).");
        }
        Directory.CreateDirectory(cwd);
        var win = RuntimeInformation.IsOSPlatform(OSPlatform.Windows);
        var psi = new ProcessStartInfo(win ? "cmd.exe" : "/bin/sh")
        {
            WorkingDirectory = cwd,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            RedirectStandardInput = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8,
        };
        if (win) { psi.ArgumentList.Add("/d"); psi.ArgumentList.Add("/s"); psi.ArgumentList.Add("/c"); psi.ArgumentList.Add("chcp 65001>nul & " + command); }
        else { psi.ArgumentList.Add("-c"); psi.ArgumentList.Add(command); }
        psi.Environment["FORCE_COLOR"] = "0";
        psi.Environment["CI"] = "true"; // test runners: no watch mode, plain output

        Emit(TerminalStream.System, $"$ {command}");
        var p = new Process { StartInfo = psi, EnableRaisingEvents = true };
        p.OutputDataReceived += (_, e) => { if (e.Data is not null) Emit(TerminalStream.Stdout, e.Data); };
        p.ErrorDataReceived += (_, e) => { if (e.Data is not null) Emit(TerminalStream.Stderr, e.Data); };
        p.Exited += (_, _) =>
        {
            p.WaitForExit(); // flush async readers
            Emit(TerminalStream.System, $"[exit {p.ExitCode}]");
            lock (_gate) if (ReferenceEquals(_proc, p)) _proc = null;
            RunningChanged?.Invoke(false);
            p.Dispose();
        };
        try
        {
            p.Start();
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            throw new HostException($"Could not start the shell: {ex.Message}");
        }
        lock (_gate) _proc = p;
        p.StandardInput.Close(); // no interactive input: prompts fail fast instead of hanging
        p.BeginOutputReadLine();
        p.BeginErrorReadLine();
        RunningChanged?.Invoke(true);
    }

    public void Stop()
    {
        Process? p;
        lock (_gate) p = _proc;
        if (p is null) return;
        try
        {
            p.Kill(entireProcessTree: true);
            Emit(TerminalStream.System, "^C");
        }
        catch (InvalidOperationException)
        {
            // already exited
        }
    }

    public void Clear()
    {
        lock (_gate) _tail.Clear();
    }

    private void Emit(TerminalStream stream, string text)
    {
        var line = new TerminalLine(DateTimeOffset.Now, stream, text);
        lock (_gate)
        {
            _tail.AddLast(line);
            while (_tail.Count > TailSize) _tail.RemoveFirst();
        }
        Line?.Invoke(line);
    }

    public void Dispose() => Stop();
}
