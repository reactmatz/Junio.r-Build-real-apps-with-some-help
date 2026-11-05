// Message bridge to the .NET host. Same protocol over two transports:
//   desktop window → WebView2 postMessage
//   any browser / phone → WebSocket to the Junio.r companion server (after pairing)
// JS → .NET: { id, cmd, args }
// .NET → JS: { type: "response", id, ok, result | error } | { type: "event", event, payload }

import { useSyncExternalStore } from "react";

type Incoming = { type: "response"; id: number; ok: boolean; result?: unknown; error?: string } | { type: "event"; event: string; payload: unknown };

interface WebViewHost {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: (e: MessageEvent<Incoming>) => void): void;
}

declare global {
  interface Window {
    chrome?: { webview?: WebViewHost };
  }
}

const webview = window.chrome?.webview;
/** Running inside the Junio.r desktop window. */
export const isDesktop = !!webview;

const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
const listeners = new Map<string, Set<(payload: unknown) => void>>();
let nextId = 1;

function receive(data: Incoming) {
  if (data.type === "event") {
    listeners.get(data.event)?.forEach((cb) => cb(data.payload));
    return;
  }
  const call = pending.get(data.id);
  if (!call) return;
  pending.delete(data.id);
  if (data.ok) call.resolve(data.result);
  else call.reject(new Error(data.error ?? "Unknown error"));
}

webview?.addEventListener("message", ({ data }) => receive(data));

// ------------------------------------------------------------------ browser transport

/** checking → (unpaired | open) ; open ⇄ reconnecting ; unreachable when the PC app is closed. */
export type Connection = "desktop" | "checking" | "unpaired" | "open" | "reconnecting" | "unreachable";

let connection: Connection = isDesktop ? "desktop" : "checking";
const connListeners = new Set<() => void>();
function setConnection(c: Connection) {
  if (c === connection) return;
  connection = c;
  connListeners.forEach((l) => l());
}

export function useConnection(): Connection {
  return useSyncExternalStore(
    (cb) => {
      connListeners.add(cb);
      return () => connListeners.delete(cb);
    },
    () => connection,
  );
}

let socket: WebSocket | null = null;
let retry = 0;
let retryTimer: number | undefined;

async function sessionValid(): Promise<boolean | null> {
  try {
    const r = await fetch("/api/session", { cache: "no-store" });
    return r.ok ? true : r.status === 401 ? false : null;
  } catch {
    return null; // PC app closed or network gone
  }
}

async function connect() {
  clearTimeout(retryTimer);
  const valid = await sessionValid();
  if (valid === false) return setConnection("unpaired");
  if (valid === null) return scheduleRetry();

  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/bridge`);
  socket = ws;
  ws.onopen = () => {
    retry = 0;
    setConnection("open");
    listeners.get("__connected")?.forEach((cb) => cb(null));
  };
  ws.onmessage = (e) => {
    try {
      receive(JSON.parse(e.data as string) as Incoming);
    } catch {
      // ignore malformed frames
    }
  };
  ws.onclose = () => {
    if (socket !== ws) return;
    socket = null;
    for (const [id, call] of pending) {
      call.reject(new Error("Connection to Junio.r was lost."));
      pending.delete(id);
    }
    scheduleRetry();
  };
}

function scheduleRetry() {
  setConnection(connection === "checking" || connection === "unreachable" ? "unreachable" : "reconnecting");
  retry = Math.min(retry + 1, 6);
  retryTimer = window.setTimeout(connect, 500 * 2 ** retry); // 1 s … 32 s
}

/** Exchanges a 6-digit code (or a one-time link code) for a session cookie, then connects. */
export async function pair(code: string, name?: string): Promise<void> {
  const r = await fetch("/api/pair", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: code.trim(), name }),
  });
  if (r.status === 429) throw new Error("Too many attempts. Wait a few minutes and try again.");
  if (!r.ok) throw new Error("Wrong or expired code.");
  await connect();
}

if (!isDesktop) {
  const params = new URLSearchParams(location.search);
  const code = params.get("pair");
  if (code) {
    history.replaceState(null, "", location.pathname); // don't keep the code in the address bar
    pair(code).catch(() => connect());
  } else {
    void connect();
  }
  window.addEventListener("online", () => connection !== "open" && connect());
}

// ------------------------------------------------------------------ API

/** Calls a .NET command and resolves with its result. */
export function invoke<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const id = nextId++;
  if (webview) {
    return new Promise<T>((resolve, reject) => {
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      webview.postMessage({ id, cmd, args });
    });
  }
  if (!socket || socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error("Not connected to Junio.r."));
  const ws = socket;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    ws.send(JSON.stringify({ id, cmd, args }));
  });
}

/** Subscribes to a .NET event. Returns the unsubscribe function. "__connected" fires after each (re)connect in a browser. */
export function listen<T>(event: string, cb: (payload: T) => void): () => void {
  const set = listeners.get(event) ?? new Set();
  const handler = cb as (payload: unknown) => void;
  set.add(handler);
  listeners.set(event, set);
  return () => set.delete(handler);
}
