import { ChevronDown, ChevronRight, File, FilePlus, FolderOpen, FolderPlus, RefreshCw } from "lucide-react";
import { useState } from "react";
import { isDesktop } from "../../lib/bridge";
import type { FileNode } from "../../lib/types";

/** VS Code-style tree of the user's workspace. Files the current task expects but that don't exist yet show as ghosts. */
export function Explorer({
  tree,
  active,
  ghosts,
  onOpen,
  onCreate,
  onRefresh,
  onReveal,
}: {
  tree: FileNode | null;
  active: string | null;
  ghosts: string[];
  onOpen: (path: string) => void;
  onCreate: (path: string, folder: boolean) => void;
  onRefresh: () => void;
  onReveal: () => void;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState<null | "file" | "folder">(null);
  const [name, setName] = useState("");

  const toggle = (p: string) =>
    setCollapsed((s) => {
      const n = new Set(s);
      if (n.has(p)) n.delete(p);
      else n.add(p);
      return n;
    });

  const render = (n: FileNode, depth: number): React.ReactNode =>
    n.isDir ? (
      <div key={n.path || "/"}>
        {depth >= 0 && (
          <button onClick={() => toggle(n.path)} className="flex w-full items-center gap-1.5 py-1 pr-3 text-left text-[12.5px] text-fg2 hover:bg-elevated" style={{ paddingLeft: 12 + depth * 12 }}>
            {collapsed.has(n.path) ? <ChevronRight size={13} className="text-muted" /> : <ChevronDown size={13} className="text-muted" />}
            <span className="truncate">{n.name}</span>
          </button>
        )}
        {!collapsed.has(n.path) && n.children?.map((c) => render(c, depth + 1))}
      </div>
    ) : (
      <button
        key={n.path}
        onClick={() => onOpen(n.path)}
        className={`flex w-full items-center gap-1.5 py-1 pr-3 text-left text-[12.5px] ${n.path === active ? "bg-violet/14 text-fg" : "text-fg2 hover:bg-elevated"}`}
        style={{ paddingLeft: 26 + depth * 12 }}
        title={n.path}
      >
        <File size={13} className={n.path === active ? "text-violet-soft" : "text-muted"} />
        <span className="truncate">{n.name}</span>
      </button>
    );

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 px-3 py-2.5">
        <span className="flex-1 text-[10px] font-semibold tracking-[1.1px] text-muted">EXPLORER</span>
        <IconBtn title="New file" onClick={() => setCreating("file")} icon={FilePlus} />
        <IconBtn title="New folder" onClick={() => setCreating("folder")} icon={FolderPlus} />
        <IconBtn title="Refresh" onClick={onRefresh} icon={RefreshCw} />
        {isDesktop && <IconBtn title="Open folder in Explorer" onClick={onReveal} icon={FolderOpen} />}
      </div>
      {creating && (
        <form
          className="px-3 pb-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) onCreate(name.trim(), creating === "folder");
            setCreating(null);
            setName("");
          }}
        >
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setCreating(null)}
            onKeyDown={(e) => e.key === "Escape" && setCreating(null)}
            placeholder={creating === "folder" ? "src/components" : "src/index.ts"}
            className="h-7 w-full rounded-md border border-violet/50 bg-canvas px-2 font-mono text-xs outline-none"
          />
        </form>
      )}
      <div className="flex-1 overflow-y-auto pb-3">
        {tree && render(tree, -1)}
        {ghosts.map((g) => (
          <button
            key={g}
            onClick={() => onCreate(g, false)}
            className="flex w-full items-center gap-1.5 py-1 pr-3 pl-3 text-left text-[12.5px] text-muted/70 hover:text-fg2"
            title={`Create ${g}`}
          >
            <FilePlus size={13} />
            <span className="truncate italic">{g}</span>
            <span className="ml-auto rounded bg-fg2/10 px-1.5 text-[10px] not-italic">next</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function IconBtn({ icon: Icon, title, onClick }: { icon: typeof File; title: string; onClick: () => void }) {
  return (
    <button onClick={onClick} title={title} aria-label={title} className="rounded p-1 text-muted hover:bg-elevated hover:text-fg">
      <Icon size={13} />
    </button>
  );
}
