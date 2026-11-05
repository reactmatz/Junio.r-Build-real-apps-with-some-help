import { Check, Copy, Laptop, Loader2, RefreshCw, ShieldCheck, Smartphone, Wifi, X } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { api, errorText } from "../lib/api";
import { useEvent } from "../lib/hooks";
import type { CompanionInfo } from "../lib/types";
import { Badge, Button, Modal } from "./ui";

/** "Connect Mobile Companion": QR code over the local Wi-Fi (Module C). */
export function CompanionModal({ onClose }: { onClose: () => void }) {
  const [info, setInfo] = useState<CompanionInfo | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api.companionInfo().then(setInfo, (e) => setErr(errorText(e)));
    const t = setInterval(() => api.companionInfo().then(setInfo, () => {}), 60_000); // QR token rotates
    return () => clearInterval(t);
  }, []);
  useEvent<CompanionInfo>("companion", setInfo);

  useEffect(() => {
    if (!info?.qrUrl) return setQr(null);
    QRCode.toDataURL(info.qrUrl, { margin: 1, width: 440, color: { dark: "#0B0C0E", light: "#E6E8EB" }, errorCorrectionLevel: "M" }).then(setQr, () => setQr(null));
  }, [info?.qrUrl]);

  const enable = async (lan: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      setInfo(await api.companionSetLan(lan));
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const ip = info?.lanUrls[0]?.replace(/^https?:\/\//, "") ?? null;
  const paired = info?.devices.filter((d) => !d.local) ?? [];

  return (
    <Modal onClose={onClose} label="Connect Mobile Companion" width="max-w-[480px]">
      <div className="flex flex-col gap-5 p-6">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-violet/14 p-2.5">
            <Smartphone size={18} className="text-violet-soft" />
          </div>
          <div className="flex-1">
            <h2 className="text-base font-semibold">Connect Mobile Companion</h2>
            <p className="text-xs text-muted">Storyboard, reviews and terminal on your phone</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-muted hover:text-fg">
            <X size={18} />
          </button>
        </div>

        {!info ? (
          <div className="flex h-40 items-center justify-center text-muted">
            <Loader2 className="animate-spin" />
          </div>
        ) : !info.lan ? (
          <div className="flex flex-col items-center gap-4 rounded-xl border border-line bg-canvas p-6 text-center">
            <Wifi size={28} className="text-fg2" />
            <p className="text-sm leading-relaxed text-fg2">Allow devices on your Wi-Fi to reach Junio.r. Windows may ask to allow it on private networks — click Allow.</p>
            <Button variant="primary" icon={Wifi} loading={busy} onClick={() => enable(true)}>
              Allow devices on my Wi-Fi
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-col items-center gap-3">
              <div className="rounded-2xl bg-fg p-3">{qr ? <img src={qr} alt="Pairing QR code" className="size-52" /> : <div className="flex size-52 items-center justify-center text-canvas">No network found</div>}</div>
              <p className="flex items-center gap-1.5 text-[11px] text-muted">
                <Loader2 size={12} className="animate-spin text-violet-soft" /> Waiting for your phone… the code works once
              </p>
            </div>
            <p className="text-center text-[13px] leading-relaxed text-fg2">
              Scan with your phone camera on the same Wi-Fi network{ip ? <> (e.g., <span className="font-mono text-fg">{ip.split(":")[0]}</span>)</> : null} to sync your storyboard and live code reviews.
            </p>
            <div className="flex flex-col gap-2 rounded-xl border border-line bg-canvas p-3 text-xs">
              <Row icon={Laptop} k="This computer" v={`${info.hostName} · ${ip ?? "—"}`} />
              <Row icon={Smartphone} k="Or type the code" v={info.pairingCode.replace(/(\d{3})(\d{3})/, "$1 $2")} accent />
            </div>
            {paired.length > 0 && (
              <div className="flex flex-col gap-1.5">
                {paired.map((d) => (
                  <div key={d.id} className="flex items-center gap-2 text-xs">
                    <span className={`size-2 rounded-full ${d.connected ? "bg-green" : "bg-faint"}`} />
                    <span className="flex-1">{d.name}</span>
                    {d.connected && <Badge tone="green">connected</Badge>}
                    <button className="text-muted hover:text-red" onClick={() => api.companionRevoke(d.id).then(setInfo)}>
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center gap-2 text-[11px] text-muted">
              <ShieldCheck size={13} className="text-green" /> Local network only · nothing leaves your Wi-Fi
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => enable(false)} loading={busy}>
                Turn off
              </Button>
              <Button variant="ghost" icon={RefreshCw} onClick={() => api.companionNewCode().then(setInfo)}>
                New code
              </Button>
              <Button
                className="flex-1"
                icon={copied ? Check : Copy}
                disabled={!info.qrUrl}
                onClick={() => {
                  if (!info.qrUrl) return;
                  void navigator.clipboard?.writeText(info.qrUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? "Copied" : "Copy link"}
              </Button>
            </div>
          </>
        )}
        {(err || info?.error) && <p className="text-sm text-red">{err ?? info?.error}</p>}
      </div>
    </Modal>
  );
}

function Row({ icon: Icon, k, v, accent }: { icon: typeof Laptop; k: string; v: string; accent?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <Icon size={14} className="text-muted" />
      <span className="flex-1 text-muted">{k}</span>
      <span className={`font-mono ${accent ? "text-violet-soft" : "text-fg"}`}>{v}</span>
    </div>
  );
}
