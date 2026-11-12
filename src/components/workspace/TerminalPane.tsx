import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { Square, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "../../lib/api";
import { isDesktop, listen } from "../../lib/bridge";
import type { TerminalLine } from "../../lib/types";

const COLORS = { stdout: "", stderr: "\x1b[38;2;252;165;165m", system: "\x1b[38;2;155;161;171m" } as const;
const prompt = (cwd: string) => `${cwd === "." ? "" : `\x1b[38;2;155;161;171m${cwd}\x1b[0m `}\x1b[38;2;129;140;248m❯\x1b[0m `;

/**
 * xterm.js view over the .NET command runner. Commands run in the project's workspace;
 * the line you type is sent on Enter, Ctrl+C stops the running command.
 */
export function TerminalPane({ projectId, height }: { projectId: string; height: number }) {
  const host = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  const cwdRef = useRef(".");

  useEffect(() => {
    const t = new Terminal({
      fontFamily: '"JetBrains Mono Variable", Consolas, monospace',
      fontSize: 12.5,
      lineHeight: 1.35,
      cursorBlink: true,
      convertEol: true,
      disableStdin: !isDesktop,
      theme: { background: "#141619", foreground: "#C9CED6", cursor: "#818CF8", selectionBackground: "#6366F155", black: "#0B0C0E", brightBlack: "#646B76" },
    });
    const fit = new FitAddon();
    t.loadAddon(fit);
    t.open(host.current!);
    fit.fit();
    term.current = t;

    let buffer = "";
    const PROMPT = () => prompt(cwdRef.current);
    const write = (l: TerminalLine) => {
      const color = COLORS[l.stream];
      if (buffer && !runningRef.current) t.write("\r\x1b[2K"); // keep the user's half-typed line tidy
      t.writeln(`${color}${l.text}${color ? "\x1b[0m" : ""}`);
      if (!runningRef.current) t.write(PROMPT() + buffer);
    };

    api.terminalTail().then(({ running, cwd, lines }) => {
      runningRef.current = running;
      cwdRef.current = cwd ?? ".";
      setRunning(running);
      lines.forEach(write);
      if (!running) t.write(PROMPT());
    }, () => t.write(PROMPT()));

    const offLine = listen<TerminalLine>("terminal", write);
    const offState = listen<{ running: boolean; cwd?: string }>("terminal_state", ({ running, cwd }) => {
      runningRef.current = running;
      if (cwd) cwdRef.current = cwd;
      setRunning(running);
      if (!running) t.write(PROMPT());
    });

    const sub = t.onData((d) => {
      if (d === "\x03") {
        void api.stopCommand();
        return;
      }
      if (runningRef.current) return;
      if (d === "\r") {
        const cmd = buffer.trim();
        buffer = "";
        t.write("\r\n");
        if (cmd === "clear" || cmd === "cls") {
          t.clear();
          void api.clearTerminal();
          t.write(PROMPT());
        } else if (cmd) {
          runningRef.current = true;
          setRunning(true);
          api.runCommand(projectId, cmd).catch((e) => {
            runningRef.current = false;
            setRunning(false);
            t.writeln(`\x1b[38;2;239;68;68m${errorText(e)}\x1b[0m`);
            t.write(PROMPT());
          });
        } else t.write(PROMPT());
      } else if (d === "\x7f") {
        if (buffer.length) {
          buffer = buffer.slice(0, -1);
          t.write("\b \b");
        }
      } else if (d >= " " || d.length > 1) {
        const clean = d.replace(/[\r\n]+/g, " ");
        buffer += clean;
        t.write(clean);
      }
    });

    const ro = new ResizeObserver(() => fit.fit());
    ro.observe(host.current!);
    return () => {
      ro.disconnect();
      sub.dispose();
      offLine();
      offState();
      t.dispose();
    };
  }, [projectId]);

  return (
    <div className="flex flex-col border-t border-line bg-panel" style={{ height }}>
      <div className="flex items-center gap-3 border-b border-line px-3 py-1.5">
        <span className="border-b-2 border-violet pb-1 text-xs font-semibold">Terminal</span>
        <span className="flex-1 truncate font-mono text-[11px] text-muted">workspace · {isDesktop ? "type a command and press Enter" : "read-only on this device"}</span>
        {running && (
          <button onClick={() => api.stopCommand()} className="flex items-center gap-1 text-[11px] text-red hover:underline">
            <Square size={10} /> Stop (Ctrl+C)
          </button>
        )}
        <button
          title="Clear"
          onClick={() => {
            term.current?.clear();
            void api.clearTerminal();
          }}
          className="text-muted hover:text-fg"
        >
          <Trash2 size={13} />
        </button>
      </div>
      <div ref={host} className="min-h-0 flex-1" />
    </div>
  );
}
