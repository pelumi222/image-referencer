"use client";

import * as db from "./db";
import { type SearchRecord, type Signal, type TasteModel, EMPTY_MODEL, buildModel } from "./taste";
import { uid } from "./image";

/**
 * Browser side of the taste memory. Every signal is kept on this device and, when the
 * server has a database, sent there too so the app learns from everyone's use.
 */

export function deviceId() {
  const KEY = "ir-device";
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = uid();
    localStorage.setItem(KEY, id);
  }
  return id;
}

let serverOn: boolean | null = null;
const queue: { searches: SearchRecord[]; signals: Signal[] } = { searches: [], signals: [] };
let timer: ReturnType<typeof setTimeout> | null = null;

const body = () => JSON.stringify({ searches: queue.searches.splice(0, 20), signals: queue.signals.splice(0, 500) });

export async function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (serverOn === false) {
    queue.searches.length = queue.signals.length = 0;
    return;
  }
  while (queue.searches.length || queue.signals.length) {
    try {
      const res = await fetch("/api/taste", { method: "POST", headers: { "Content-Type": "application/json" }, body: body() });
      const j = (await res.json()) as { enabled?: boolean };
      if (j.enabled === false) {
        serverOn = false;
        queue.searches.length = queue.signals.length = 0;
      } else serverOn = true;
    } catch {
      return; // offline: these stay on this device only
    }
  }
}

function later() {
  timer ??= setTimeout(flush, 3000);
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    if (serverOn === false || !(queue.searches.length || queue.signals.length)) return;
    navigator.sendBeacon("/api/taste", new Blob([body()], { type: "application/json" }));
  });
}

export async function recordSearch(rec: Omit<SearchRecord, "id" | "at" | "device">): Promise<string> {
  const full: SearchRecord = { ...rec, id: uid(), at: Date.now(), device: deviceId() };
  queue.searches.push(full);
  later();
  db.saveSearch(full).catch(() => {});
  return full.id;
}

export async function record(signals: Omit<Signal, "id" | "at" | "device">[]) {
  if (!signals.length) return;
  const device = deviceId();
  const full = signals.map((s, i) => ({ ...s, id: uid(), at: Date.now() + i, device }));
  queue.signals.push(...full);
  later();
  await db.addSignals(full).catch(() => {});
}

/** The current taste model: the shared one when a database is connected, otherwise this device's own */
export async function loadTaste(): Promise<TasteModel> {
  if (serverOn !== false) {
    try {
      await flush();
      const j = (await (await fetch("/api/taste")).json()) as { enabled: boolean; model?: TasteModel };
      serverOn = j.enabled;
      if (j.enabled && j.model) return j.model;
    } catch {}
  }
  try {
    return buildModel(await db.listSignals(), false);
  } catch {
    return EMPTY_MODEL;
  }
}
