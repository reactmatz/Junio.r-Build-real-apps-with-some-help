using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

namespace Junior.Core;

/// <summary>
/// Runs shell commands inside a project's workspace and streams their output (stdout/stderr) line by line.
/// One command at a time; the last lines are kept so the editor and the phone can show the history.
/// (Line-based, not a PTY: interactive full-screen programs like vim are not supported.)
/// Every command is a new shell process, so the current folder is kept here: `cd` is handled by the service
/// (it never leaves the workspace), and common Unix commands (ls, pwd, cat…) also work on Windows.
/// </summary>
public sealed class TerminalService : IDisposable
{
    private const int TailSize = 400;
    private readonly Lock _gate = new();
    private readonly LinkedList<TerminalLine> _tail = new();
    private Process? _proc;
    private readonly Dictionary<string, string> _cwd = new(StringComparer.OrdinalIgnoreCase); // workspace root → current folder
    private string _root = "";
    private static readonly bool Win = RuntimeInformation.IsOSPlatform(OSPlatform.Windows);

    public event Action<TerminalLine>? Line;
    public event Action<bool>? RunningChanged;

    public bool Running { get { lock (_gate) return _proc is { HasExited: false }; } }

    public IReadOnlyList<TerminalLine> Tail(int max = TailSize)
    {
        lock (_gate) return [.. _tail.Skip(Math.Max(0, _tail.Count - max))];
    }

    /// <summary>The current folder relative to the workspace, "." at its root (shown in the prompt).</summary>
    public string CurrentDir
    {
        get
        {
            lock (_gate)
            {
                if (_root.Length == 0 || !_cwd.TryGetValue(_root, out var dir)) return ".";
                var rel = Path.GetRelativePath(_root, dir).Replace('\\', '/');
                return rel == "." ? "." : rel;
            }
        }
    }

    public void Run(string command, string workspace)
    {
        command = (command ?? "").Trim().TrimEnd(';').Trim();
        if (command.Length == 0) return;
        lock (_gate)
        {
            if (_proc is { HasExited: false }) throw new HostException("A command is still running. Stop it first (Ctrl+C).");
        }
        var root = Path.GetFullPath(workspace).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        Directory.CreateDirectory(root);
        string cwd;
        lock (_gate)
        {
            _root = root;
            if (!_cwd.TryGetValue(root, out cwd!) || !Directory.Exists(cwd)) _cwd[root] = cwd = root;
        }
        var shown = command;

        // Leading `cd` steps ("cd app", "cd app && npm install") change the remembered folder.
        while (TakeCd(ref command, out var target))
        {
            if (!ChangeDir(root, ref cwd, target, shown)) return;
            if (command.Length == 0)
            {
                Emit(TerminalStream.System, $"$ {shown}");
                Emit(TerminalStream.System, "[exit 0]");
                RunningChanged?.Invoke(false);
                return;
            }
        }

        if (command == "pwd")
        {
            Emit(TerminalStream.System, $"$ {shown}");
            Emit(TerminalStream.Stdout, cwd);
            Emit(TerminalStream.System, "[exit 0]");
            RunningChanged?.Invoke(false);
            return;
        }
        if (Win) command = Translate(command);
        var win = Win;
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

        Emit(TerminalStream.System, $"$ {shown}");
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

    private static readonly Regex CdRx = new(@"^cd(?:\s+/d)?(?:(?:\s+|(?=\.))(""[^""]*""|[^&;]+?))?\s*(?:(?:&&|;)\s*(.*))?$", RegexOptions.IgnoreCase | RegexOptions.Singleline);

    private static bool TakeCd(ref string command, out string target)
    {
        target = "";
        var m = CdRx.Match(command);
        if (!m.Success) return false;
        target = m.Groups[1].Value.Trim().Trim('"');
        command = m.Groups[2].Value.Trim().TrimEnd(';').Trim();
        return true;
    }

    private bool ChangeDir(string root, ref string cwd, string target, string shown)
    {
        string next;
        if (target is "" or "~" or "/" or "\\") next = root;
        else next = Path.GetFullPath(Path.Combine(cwd, target.Replace('/', Path.DirectorySeparatorChar)));
        next = next.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        string? error = null;
        if (!next.Equals(root, StringComparison.OrdinalIgnoreCase) && !next.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            error = "The terminal stays inside this project's workspace.";
        else if (!Directory.Exists(next))
            error = $"Folder not found: {target}";
        if (error is not null)
        {
            Emit(TerminalStream.System, $"$ {shown}");
            Emit(TerminalStream.Stderr, error);
            Emit(TerminalStream.System, "[exit 1]");
            RunningChanged?.Invoke(false);
            return false;
        }
        cwd = next;
        lock (_gate) _cwd[root] = next;
        return true;
    }

    /// <summary>Unix habits on Windows' cmd.exe: ls, cat, rm, cp, mv, touch, which.</summary>
    private static string Translate(string command)
    {
        var m = Regex.Match(command, @"^(\S+)\s*(.*)$", RegexOptions.Singleline);
        if (!m.Success) return command;
        var (verb, rest) = (m.Groups[1].Value, m.Groups[2].Value.Trim());
        if (rest.Contains("&&") || rest.Contains('|') || rest.Contains('>')) return command; // leave compound commands alone
        var flags = rest.Split(' ', StringSplitOptions.RemoveEmptyEntries).Where(a => a.StartsWith('-')).ToArray();
        var args = string.Join(' ', rest.Split(' ', StringSplitOptions.RemoveEmptyEntries).Where(a => !a.StartsWith('-')).Select(a => a.Replace('/', '\\')));
        bool Has(char c) => flags.Any(f => !f.StartsWith("--") && f.Contains(c));
        return verb switch
        {
            "ls" or "ll" => (verb == "ll" || Has('l') ? "dir " : "dir /b ") + (Has('a') ? "/a " : "") + args,
            "cat" => "type " + args,
            "rm" => Has('r') ? $"rmdir /s /q {args}" : $"del /q {args}",
            "cp" => Has('r') ? $"xcopy /e /i /y {args}" : $"copy /y {args}",
            "mv" => "move /y " + args,
            "touch" => $"type nul >> {args}",
            "which" => "where " + args,
            "mkdir" when Has('p') => "mkdir " + args, // cmd's mkdir already creates parents
            _ => command,
        };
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
