import { ArrowLeft, Globe, Loader2, Settings as SettingsIcon } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { CompanionModal } from "./components/CompanionModal";
import { JobBar } from "./components/JobBar";
import { Wordmark } from "./components/Logo";
import { PairScreen } from "./components/PairScreen";
import { SettingsModal } from "./components/SettingsModal";
import { WindowButtons, useWindowDrag } from "./components/WindowButtons";
import { api, errorText } from "./lib/api";
import { isDesktop, useConnection } from "./lib/bridge";
import { useEvent, useMedia } from "./lib/hooks";
import type { Settings } from "./lib/types";
import { Companion } from "./pages/Companion";
import { ImportHub } from "./pages/ImportHub";

// Monaco + xterm only load when a project is opened.
const Workspace = lazy(() => import("./pages/Workspace"));

export default function App() {
  const conn = useConnection();
  const narrow = useMedia("(max-width: 720px)");
  if (!isDesktop && conn !== "open") return <PairScreen />;
  if (!isDesktop && narrow) return <Companion />;
  return <Shell />;
}

function Shell() {
  useWindowDrag();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showCompanion, setShowCompanion] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const loadSettings = useCallback(() => api.getSettings().then(setSettings, () => {}), []);
  useEffect(() => {
    void loadSettings();
    api
      .lastProject()
      .then((id) => id && setProjectId(id))
      .catch(() => {})
      .finally(() => setRestored(true));
  }, [loadSettings]);
  useEvent("__connected", () => void loadSettings());

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const openInBrowser = async () => {
    try {
      await api.openInBrowser();
    } catch (e) {
      setToast(errorText(e));
    }
  };

  const header = (center: React.ReactNode = null, right: React.ReactNode = null) => (
    <header data-drag className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-panel pr-2 pl-4">
      {projectId && (
        <button onClick={() => setProjectId(null)} title="Back to projects" className="text-muted hover:text-fg">
          <ArrowLeft size={16} />
        </button>
      )}
      <button onClick={() => setProjectId(null)} className="shrink-0" aria-label="Home">
        <Wordmark height={20} />
      </button>
      <div className="flex min-w-0 flex-1 items-center justify-center">{center}</div>
      {right}
      {isDesktop && (
        <button onClick={openInBrowser} title="Open in browser" className="rounded-md p-1.5 text-muted hover:bg-elevated hover:text-fg">
          <Globe size={16} />
        </button>
      )}
      <button onClick={() => setShowSettings(true)} title="Settings" className="rounded-md p-1.5 text-muted hover:bg-elevated hover:text-fg">
        <SettingsIcon size={16} />
      </button>
      {isDesktop && <WindowButtons />}
    </header>
  );

  const spinner = (
    <div className="flex flex-1 items-center justify-center text-fg2">
      <Loader2 className="animate-spin" />
    </div>
  );

  return (
    <div className="flex h-full flex-col bg-canvas">
      {!restored ? (
        <>
          {header()}
          {spinner}
        </>
      ) : projectId ? (
        <Suspense fallback={<>{header()}{spinner}</>}>
          <Workspace key={projectId} projectId={projectId} onCompanion={() => setShowCompanion(true)} header={header} />
        </Suspense>
      ) : (
        <>
          {header()}
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ImportHub settings={settings} onOpen={setProjectId} onSettings={() => setShowSettings(true)} />
          </div>
        </>
      )}

      <JobBar />
      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} onSaved={setSettings} />}
      {showCompanion && <CompanionModal onClose={() => setShowCompanion(false)} />}
      {toast && <div className="fixed bottom-14 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-red/40 bg-elevated px-4 py-2 text-sm text-fg shadow-lg">{toast}</div>}
    </div>
  );
}
