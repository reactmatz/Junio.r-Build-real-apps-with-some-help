import { Check, ExternalLink, KeyRound, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorText } from "../lib/api";
import type { Settings } from "../lib/types";
import { Badge, Button, Modal, SectionLabel } from "./ui";

const MODELS = [
  ["gemini-3.8-flash", "Gemini 3.8 Flash — fast, recommended"],
  ["gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite — cheapest"],
  ["gemini-3.1-pro-preview", "Gemini 3.1 Pro (preview) — deepest analysis"],
];

/** API keys never come back to the UI: it only learns whether they are set. */
export function SettingsModal({ onClose, onSaved }: { onClose: () => void; onSaved?: (s: Settings) => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [key, setKey] = useState("");
  const [gh, setGh] = useState("");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api.getSettings().then((v) => {
      setS(v);
      setModel(v.model);
    }, (e) => setErr(errorText(e)));
  }, []);

  const save = async (extra: Parameters<typeof api.saveSettings>[0] = {}) => {
    setBusy(true);
    setErr(null);
    try {
      const v = await api.saveSettings({ geminiApiKey: key || undefined, githubToken: gh || undefined, model, ...extra });
      setS(v);
      setKey("");
      setGh("");
      onSaved?.(v);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const custom = !MODELS.some(([id]) => id === model);
  const field = "h-10 w-full rounded-lg border border-line bg-canvas px-3 text-sm outline-none placeholder:text-muted focus:border-violet/60";

  return (
    <Modal onClose={onClose} label="Settings" width="max-w-[520px]">
      <div className="flex items-center gap-3 border-b border-line px-6 py-4">
        <KeyRound size={18} className="text-violet-soft" />
        <h2 className="flex-1 text-base font-semibold">Settings</h2>
        <button onClick={onClose} aria-label="Close" className="text-muted hover:text-fg">
          <X size={18} />
        </button>
      </div>
      <div className="flex flex-col gap-5 px-6 py-5">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <SectionLabel>Gemini API key</SectionLabel>
            {s?.hasGeminiKey && <Badge tone="green">{s.geminiKeyFromEnv ? "from GEMINI_API_KEY" : "saved"}</Badge>}
          </div>
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={s?.hasGeminiKey ? "•••••••• (type to replace)" : "Paste your key"} className={field} autoComplete="off" />
          <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs text-violet-soft hover:underline">
            Get a free key in Google AI Studio <ExternalLink size={11} />
          </a>
        </div>
        <div className="flex flex-col gap-2">
          <SectionLabel>Model</SectionLabel>
          <select value={custom ? "custom" : model} onChange={(e) => setModel(e.target.value === "custom" ? "" : e.target.value)} className={field}>
            {MODELS.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
            <option value="custom">Other model id…</option>
          </select>
          {custom && <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="e.g. gemini-3.8-flash" className={`${field} font-mono`} />}
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <SectionLabel>GitHub token (optional)</SectionLabel>
            {s?.hasGitHubToken && <Badge tone="green">saved</Badge>}
          </div>
          <input type="password" value={gh} onChange={(e) => setGh(e.target.value)} placeholder="For private repos and a higher rate limit" className={field} autoComplete="off" />
          <p className="text-xs leading-relaxed text-muted">A fine-grained token with read-only “Contents” access is enough. Keys are stored only on this PC.</p>
        </div>
        {err && <p className="text-sm text-red">{err}</p>}
      </div>
      <div className="flex items-center gap-2 border-t border-line px-6 py-4">
        {s?.hasGeminiKey && !s.geminiKeyFromEnv && (
          <Button variant="ghost" size="sm" onClick={() => save({ clearGeminiKey: true })} disabled={busy}>
            Remove Gemini key
          </Button>
        )}
        <div className="flex-1" />
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Button variant="primary" icon={Check} loading={busy} onClick={() => save()} disabled={!model.trim()}>
          Save
        </Button>
      </div>
    </Modal>
  );
}
