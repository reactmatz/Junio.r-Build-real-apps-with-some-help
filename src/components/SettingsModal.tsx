import { Check, ExternalLink, KeyRound, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api, errorText } from "../lib/api";
import type { AiProvider, Settings } from "../lib/types";
import { Badge, Button, Modal, SectionLabel } from "./ui";

const GEMINI_MODELS = [
  ["gemini-3.8-flash", "Gemini 3.8 Flash — recommended"],
  ["gemini-3.5-flash-lite", "Gemini 3.5 Flash-Lite — lightest on the free quota"],
  ["gemini-3.1-pro-preview", "Gemini 3.1 Pro (preview) — deepest analysis"],
];
const CLAUDE_MODELS = [
  ["claude-haiku-5-5", "Claude Haiku 5.5 — fast, cheapest"],
  ["claude-sonnet-5-5", "Claude Sonnet 5.5 — recommended for big repos"],
  ["claude-opus-5-5", "Claude Opus 5.5 — deepest analysis"],
];

/** API keys never come back to the UI: it only learns whether they are set. */
export function SettingsModal({ onClose, onSaved }: { onClose: () => void; onSaved?: (s: Settings) => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [provider, setProvider] = useState<AiProvider>("gemini");
  const [gKey, setGKey] = useState("");
  const [cKey, setCKey] = useState("");
  const [gh, setGh] = useState("");
  const [model, setModel] = useState("");
  const [claudeModel, setClaudeModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api.getSettings().then(
      (v) => {
        setS(v);
        setProvider(v.provider ?? "gemini");
        setModel(v.model ?? "gemini-3.8-flash");
        setClaudeModel(v.claudeModel ?? "claude-haiku-5-5");
      },
      (e) => setErr(errorText(e)),
    );
  }, []);

  const save = async (extra: Parameters<typeof api.saveSettings>[0] = {}) => {
    setBusy(true);
    setErr(null);
    try {
      const v = await api.saveSettings({
        provider,
        geminiApiKey: gKey || undefined,
        anthropicApiKey: cKey || undefined,
        githubToken: gh || undefined,
        model,
        claudeModel,
        ...extra,
      });
      setS(v);
      setGKey("");
      setCKey("");
      setGh("");
      onSaved?.(v);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const claude = provider === "claude";
  const models = claude ? CLAUDE_MODELS : GEMINI_MODELS;
  const current = claude ? claudeModel : model;
  const setCurrent = claude ? setClaudeModel : setModel;
  const custom = !models.some(([id]) => id === current);
  const hasKey = claude ? s?.hasAnthropicKey : s?.hasGeminiKey;
  const keyFromEnv = claude ? s?.anthropicKeyFromEnv : s?.geminiKeyFromEnv;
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
          <SectionLabel>AI provider</SectionLabel>
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-canvas p-1">
            {(
              [
                ["gemini", "Google Gemini", "free tier"],
                ["claude", "Anthropic Claude", "paid API"],
              ] as const
            ).map(([id, label, note]) => (
              <button
                key={id}
                onClick={() => setProvider(id)}
                className={`flex flex-col items-center rounded-md py-2 text-sm font-medium transition ${provider === id ? "bg-elevated text-fg shadow-sm" : "text-muted hover:text-fg2"}`}
              >
                {label}
                <span className="text-[10.5px] font-normal text-muted">{note}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <SectionLabel>{claude ? "Anthropic API key" : "Gemini API key"}</SectionLabel>
            {hasKey && <Badge tone="green">{keyFromEnv ? `from ${claude ? "ANTHROPIC_API_KEY" : "GEMINI_API_KEY"}` : "saved"}</Badge>}
          </div>
          <input
            key={provider}
            type="password"
            value={claude ? cKey : gKey}
            onChange={(e) => (claude ? setCKey : setGKey)(e.target.value)}
            placeholder={hasKey ? "•••••••• (type to replace)" : claude ? "sk-ant-…" : "Paste your key"}
            className={field}
            autoComplete="off"
          />
          <a
            href={claude ? "https://console.anthropic.com/settings/keys" : "https://aistudio.google.com/apikey"}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 text-xs text-violet-soft hover:underline"
          >
            {claude ? "Create a key in the Anthropic Console" : "Get a free key in Google AI Studio"} <ExternalLink size={11} />
          </a>
        </div>

        <div className="flex flex-col gap-2">
          <SectionLabel>Model</SectionLabel>
          <select value={custom ? "custom" : current} onChange={(e) => setCurrent(e.target.value === "custom" ? "" : e.target.value)} className={field}>
            {models.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
            <option value="custom">Other model id…</option>
          </select>
          {custom && <input value={current} onChange={(e) => setCurrent(e.target.value)} placeholder={models[0][0]} className={`${field} font-mono`} />}
          <p className="text-xs leading-relaxed text-muted">If the model is overloaded, Junio.r retries once on a lighter one automatically.</p>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <SectionLabel>GitHub token (optional)</SectionLabel>
            {s?.hasGitHubToken && <Badge tone="green">saved</Badge>}
          </div>
          <input
            type="password"
            value={gh}
            onChange={(e) => setGh(e.target.value)}
            placeholder="For private repos and a higher rate limit"
            className={field}
            autoComplete="off"
          />
          <p className="text-xs leading-relaxed text-muted">
            A fine-grained token with read-only “Contents” access is enough. Keys are stored only on this PC.
          </p>
        </div>
        {err && <p className="text-sm text-red">{err}</p>}
      </div>
      <div className="flex items-center gap-2 border-t border-line px-6 py-4">
        {hasKey && !keyFromEnv && (
          <Button variant="ghost" size="sm" onClick={() => save(claude ? { clearAnthropicKey: true } : { clearGeminiKey: true })} disabled={busy}>
            Remove {claude ? "Claude" : "Gemini"} key
          </Button>
        )}
        <div className="flex-1" />
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Button variant="primary" icon={Check} loading={busy} onClick={() => save()} disabled={!model.trim() || !claudeModel.trim()}>
          Save
        </Button>
      </div>
    </Modal>
  );
}
