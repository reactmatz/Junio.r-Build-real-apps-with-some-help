import { AlertTriangle, Check, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useEvent } from "../lib/hooks";
import type { JobProgress } from "../lib/types";

/** Subtle progress strip at the bottom: AI jobs run in the background while the user keeps working. */
export function JobBar() {
  const [job, setJob] = useState<JobProgress | null>(null);
  useEvent<JobProgress>("job", setJob);
  useEffect(() => {
    if (job?.state !== "done" && job?.state !== "cancelled") return;
    const t = setTimeout(() => setJob(null), 4000);
    return () => clearTimeout(t);
  }, [job]);
  if (!job) return null;
  const pct = job.total > 0 ? job.done / job.total : null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40" role="status" aria-live="polite">
      <div className="pointer-events-auto mx-auto mb-3 flex w-fit max-w-[calc(100%-32px)] items-center gap-2.5 rounded-full border border-line bg-elevated/95 py-1.5 pr-2 pl-3 text-xs shadow-xl backdrop-blur">
        {job.state === "running" ? <Loader2 size={13} className="animate-spin text-violet-soft" /> : job.state === "done" ? <Check size={13} className="text-green" /> : <AlertTriangle size={13} className="text-red" />}
        <span className="truncate font-semibold">{job.title}</span>
        <span className={`truncate ${job.state === "failed" ? "text-red" : "text-fg2"}`}>{job.step}</span>
        {job.state === "running" && (
          <button onClick={() => void api.cancelJob().catch(() => {})} className="rounded-full px-2 py-0.5 font-semibold text-fg2 hover:bg-hover hover:text-fg">
            Cancel
          </button>
        )}
        {job.state !== "running" && (
          <button onClick={() => setJob(null)} aria-label="Dismiss" className="text-muted hover:text-fg">
            <X size={13} />
          </button>
        )}
      </div>
      <div className="h-[3px] overflow-hidden bg-fg/5">
        {pct === null && job.state === "running" ? (
          <div className="h-full w-1/3 animate-[slide_1.2s_ease-in-out_infinite] bg-violet" />
        ) : (
          <div className={`h-full transition-[width] duration-300 ${job.state === "failed" ? "bg-red" : "bg-violet"}`} style={{ width: `${job.state === "running" ? (pct ?? 0) * 100 : 100}%` }} />
        )}
      </div>
    </div>
  );
}
