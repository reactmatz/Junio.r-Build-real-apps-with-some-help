import { Maximize2, Minimize2, Minus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { invoke, isDesktop, listen } from "../lib/bridge";

const INTERACTIVE = "button, a, input, select, textarea, label, [role=button], [data-no-drag]";

/** Desktop only: [data-drag] areas move the borderless window; double-click maximizes. */
export function useWindowDrag() {
  useEffect(() => {
    if (!isDesktop) return;
    const down = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (e.button !== 0 || e.detail > 1 || !el.closest("[data-drag]") || el.closest(INTERACTIVE)) return;
      e.preventDefault();
      void invoke("window_drag").catch(() => {});
    };
    const dbl = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("[data-drag]") && !el.closest(INTERACTIVE)) void invoke("window_toggle_maximize").catch(() => {});
    };
    window.addEventListener("mousedown", down);
    window.addEventListener("dblclick", dbl);
    return () => {
      window.removeEventListener("mousedown", down);
      window.removeEventListener("dblclick", dbl);
    };
  }, []);
}

/** Window buttons on the right (Windows order), drawn as macOS-style dots. */
export function WindowButtons() {
  const [max, setMax] = useState(false);
  useEffect(() => {
    if (!isDesktop) return;
    invoke<{ maximized: boolean }>("window_state").then((s) => setMax(s.maximized), () => {});
    return listen<{ maximized: boolean }>("window", (s) => setMax(s.maximized));
  }, []);
  if (!isDesktop) return null;
  const dots = [
    { cmd: "window_minimize", label: "Minimize", color: "bg-[#febc2e]", icon: Minus },
    { cmd: "window_toggle_maximize", label: max ? "Restore" : "Maximize", color: "bg-[#28c840]", icon: max ? Minimize2 : Maximize2 },
    { cmd: "window_close", label: "Close", color: "bg-[#ff5f57]", icon: X },
  ];
  return (
    <div className="group ml-1 flex items-center gap-2 border-l border-line pl-3" data-no-drag>
      {dots.map(({ cmd, label, color, icon: Icon }) => (
        <button key={cmd} onClick={() => void invoke(cmd).catch(() => {})} aria-label={label} title={label} className={`flex size-[13px] items-center justify-center rounded-full ${color}`}>
          <Icon size={8} strokeWidth={3} className="text-canvas/70 opacity-0 transition group-hover:opacity-100" />
        </button>
      ))}
    </div>
  );
}
