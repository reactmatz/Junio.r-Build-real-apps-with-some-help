import { Loader2, WifiOff } from "lucide-react";
import { useState } from "react";
import { pair, useConnection } from "../lib/bridge";
import { Wordmark } from "./Logo";
import { Button } from "./ui";

/** Shown in a browser/phone that isn't paired yet (or can't reach the PC). */
export function PairScreen() {
  const conn = useConnection();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (conn === "checking")
    return (
      <div className="flex h-full items-center justify-center text-fg2">
        <Loader2 className="animate-spin" />
      </div>
    );

  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 p-6 text-center">
      <Wordmark height={30} />
      {conn === "unreachable" || conn === "reconnecting" ? (
        <>
          <WifiOff size={26} className="text-amber" />
          <p className="max-w-[320px] text-sm leading-relaxed text-fg2">Can't reach Junio.r on your PC. Make sure it's open and that you're on the same Wi-Fi.</p>
        </>
      ) : (
        <form
          className="flex w-full max-w-[320px] flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setErr(null);
            try {
              await pair(code);
            } catch (x) {
              setErr(x instanceof Error ? x.message : String(x));
            } finally {
              setBusy(false);
            }
          }}
        >
          <p className="text-sm leading-relaxed text-fg2">Scan the QR code on your PC, or type the 6-digit code shown in “Connect Mobile Companion”.</p>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            placeholder="000 000"
            className="h-14 rounded-xl border border-line bg-panel text-center font-mono text-2xl tracking-[0.3em] outline-none focus:border-violet/60"
          />
          <Button variant="primary" size="lg" loading={busy} disabled={code.length !== 6} type="submit">
            Pair this device
          </Button>
          {err && <p className="text-sm text-red">{err}</p>}
        </form>
      )}
    </div>
  );
}
