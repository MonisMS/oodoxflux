"use client";
import type { QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { ApiError, call } from "@/lib/api-client";
import type { FieldCash } from "@/shared/schemas/billing";
import type { Job, JobSummary, StopJobResult } from "@/shared/schemas/jobs";
import { kept, outbox } from "./db";
import { savePages } from "./pages";
import { checkEntry, project, stageAfter, type Action, type Entry } from "./project";

// An operator's work goes straight to the server when there is signal. Without it, the work is saved on the phone and
// sent later, in the same order. Sending something twice is safe: the server saves a repeated action only once.

interface State {
  user: number | null;
  /** Waiting to be sent, oldest first. */
  entries: Entry[];
  offline: boolean;
  /** The login ran out. The work stays on the phone until the operator signs in again. */
  signIn: boolean;
  sending: boolean;
  /** Everything that was waiting has just arrived. */
  allSent: boolean;
}
const EMPTY: State = { user: null, entries: [], offline: false, signIn: false, sending: false, allSent: false };
/** How long an operator waits for the server when the phone has its own copy to show. */
const GLANCE = 3_000;
const QUICK = 12_000;
const PATIENT = 60_000;

let state = EMPTY;
let queries: QueryClient | undefined;
/** Goes up with every change, so an answer that was already on its way cannot bring back the old job. */
let changes = 0;
const listeners = new Set<() => void>();
const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("dharti-outbox");

function set(change: Partial<State>) {
  state = { ...state, ...change };
  for (const tell of listeners) tell();
}
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};
export const useOutbox = () => useSyncExternalStore(subscribe, () => state, () => EMPTY);
export const waitingCount = () => state.entries.length;

let ready: () => void = () => {};
const connected = new Promise<void>((resolve) => (ready = resolve));

/** Reads what waits on this phone. Entries of another operator stay there, untouched, until they sign in. */
async function reload() {
  const all = await outbox.all<Entry>().catch(() => []);
  set({ entries: all.filter((entry) => entry.user === state.user) });
}

/** Called once a signed-in operator's screen is open. */
export async function connect(user: number, client: QueryClient) {
  queries = client;
  set({ user, offline: !navigator.onLine });
  const owner = await kept.get<number>("owner").catch(() => undefined);
  if (owner !== user) {
    if (owner !== undefined) await forgetJobs();
    await kept.put("owner", user).catch(() => {});
  }
  await reload();
  ready();
  void flush();
}

/** Removes farmers' details from the phone, at sign out. Work that still waits to be sent is kept. */
export async function forgetJobs() {
  await kept.clear().catch(() => {});
  if ("caches" in window) await Promise.all([caches.delete("dharti-pages"), caches.delete("dharti-photos")]).catch(() => {});
}

// ---------- Reading ----------

const heard = () => {
  if (state.offline || state.signIn) set({ offline: false, signIn: false });
};
/** No answer, or a sign-in is needed: the work can wait on the phone. */
function canWait(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.status === 0) set({ offline: true });
  if (error.status === 401) set({ signIn: true, offline: false });
  return error.status === 0 || error.status === 401;
}
interface Copy<T> {
  at: number;
  value: T;
}
/** `savedAt` is set when this is the phone's copy, not the server's answer. */
export interface Loaded<T> {
  value: T;
  savedAt: number | null;
}
/** The server's answer, or the phone's copy without signal. `late` gets an answer that comes after the copy was shown. */
async function load<T>(key: string, path: string, late?: (fresh: Loaded<T>) => void): Promise<Loaded<T>> {
  await connected;
  const before = changes;
  const ask = async (): Promise<Loaded<T>> => {
    const value = await call<T>(path, { timeout: QUICK });
    heard();
    if (before === changes) await kept.put(key, { at: Date.now(), value }).catch(() => {});
    return { value, savedAt: null };
  };
  const asking = ask();
  // It may fail before anything below waits for it. The error is still handled there.
  asking.catch(() => {});
  try {
    const copy = late && (await kept.get<Copy<T>>(key).catch(() => undefined));
    if (!copy) return await asking;
    const first = await Promise.race([asking, new Promise<null>((resolve) => setTimeout(resolve, GLANCE, null))]);
    if (first) return first;
    asking.then((fresh) => before === changes && late(fresh), canWait);
    return { value: copy.value, savedAt: copy.at };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) await kept.remove(key).catch(() => {});
    if (!canWait(error) && !(error instanceof ApiError && error.status >= 500)) throw error;
    const copy = await kept.get<Copy<T>>(key).catch(() => undefined);
    if (!copy) throw error;
    return { value: copy.value, savedAt: copy.at };
  }
}
/** `next`: the days after. Copies saved by an older version do not have it. */
type List = { jobs: JobSummary[]; next?: JobSummary[] };
const show = (key: unknown[]) => (fresh: Loaded<unknown>) => void queries?.setQueryData(key, fresh.value);
export const loadJob = async (id: number) => (await load<Job>(`job:${id}`, `/api/jobs/${id}`, show(["job", id]))).value;
export const loadCash = async (id: number) => (await load<FieldCash[]>(`cash:${id}`, `/api/jobs/${id}/cash`, show(["job-cash", id]))).value;

export async function loadJobs(day: string): Promise<Loaded<List>> {
  try {
    const keep = (list: Loaded<List>) => kept.put("list", { at: list.savedAt ?? Date.now(), value: list.value }).catch(() => {});
    const list = await load<List>(`list:${day}`, `/api/jobs?date=${day}`, (fresh) => {
      void keep(fresh);
      queries?.setQueryData(["jobs", day], fresh);
    });
    await keep(list);
    return list;
  } catch (error) {
    // Nothing saved for this day: at least show the work that was still open.
    const last = await kept.get<Copy<List>>("list").catch(() => undefined);
    if (!last || !(error instanceof ApiError) || (error.status !== 0 && error.status !== 401)) throw error;
    const open = last.value.jobs.filter((job) => !["agreed", "disputed"].includes(stageOf(job)));
    return { value: { jobs: open, next: last.value.next?.filter((job) => Date.parse(job.startsAt) > Date.now() && !open.some((one) => one.id === job.id)) }, savedAt: last.at };
  }
}

const of = (id: number) => state.entries.filter((entry) => entry.jobId === id);
export const stageOf = (job: JobSummary) => stageAfter(job.stage, of(job.id));

const pictures = new Map<number, string>();
export function photoUrl(entry: Entry): string {
  if (!pictures.has(entry.seq)) pictures.set(entry.seq, URL.createObjectURL(entry.photo!));
  return pictures.get(entry.seq)!;
}

/**
 * Saves today's and tomorrow's jobs on the phone, with their screens, while there is signal.
 * Then the operator can open any of them in a field without signal, even after closing the app.
 */
export async function saveForLater(jobs: JobSummary[], tomorrow: string): Promise<boolean> {
  await connected;
  try {
    const next = await load<List>(`list:${tomorrow}`, `/api/jobs?date=${tomorrow}`);
    if (next.savedAt !== null) return false;
    const all = new Map([...jobs, ...next.value.jobs].filter((job) => job.stage !== "agreed").map((job) => [job.id, job]));
    for (const id of all.keys()) await load<Job>(`job:${id}`, `/api/jobs/${id}`);
    await savePages("dharti-pages", ["/op", ...[...all.keys()].map((id) => `/op/jobs/${id}`)]);
    return !state.offline && !state.signIn;
  } catch (error) {
    if (error instanceof ApiError || error instanceof TypeError || error instanceof DOMException) return false;
    throw error;
  }
}
// ---------- Sending ----------

type Answer = Job | FieldCash[] | StopJobResult;

async function deliver(entry: Omit<Entry, "seq">, late: boolean): Promise<Answer> {
  const { jobId, action } = entry;
  let path = `/api/jobs/${jobId}/${action}`;
  if (action === "breakdown") {
    // This address uses the job card's id, which exists once the start has arrived.
    const job = await call<Job>(`/api/jobs/${jobId}`, { timeout: QUICK }).catch((error) => {
      // A job stopped with no work done is cancelled, so its card is only in the phone's copy.
      if (error instanceof ApiError && error.status === 404) return kept.get<Copy<Job>>(`job:${jobId}`).then((copy) => copy?.value);
      throw error;
    });
    if (!job?.cardId) throw new ApiError(409, "JOB_NOT_STARTED", "Start the job first.");
    path = `/api/jobs/${job.cardId}/breakdown`;
  }
  const answer = await call<Answer>(path, {
    method: "POST",
    body: entry.photo ?? entry.body,
    headers: late ? { "x-done-ago": String(Math.max(0, Math.round((Date.now() - entry.doneAt) / 1000))) } : undefined,
    timeout: late ? PATIENT : action === "photos" ? 2 * QUICK : QUICK,
  });
  heard();
  return answer;
}

/** Shows and keeps the server's answer. */
async function remember({ jobId, action }: Omit<Entry, "seq">, answer: Answer) {
  changes += 1;
  if (action === "breakdown") {
    // The answer is about the next machine, so read the job itself again.
    const job = await loadJob(jobId).catch(() => null);
    if (job) queries?.setQueryData(["job", jobId], job);
    return;
  }
  const name = action === "cash" ? "cash" : "job";
  await kept.put(`${name}:${jobId}`, { at: Date.now(), value: answer }).catch(() => {});
  queries?.setQueryData([action === "cash" ? "job-cash" : "job", jobId], answer);
}

export interface Work {
  /** The job as the operator sees it now. */
  job: Pick<Job, "id" | "farmerName">;
  action: Action;
  body?: unknown;
  photo?: Blob;
}

/** Does one thing on a job. Returns the server's answer, or null when it is saved on the phone to be sent later. */
export async function perform({ job, action, body, photo }: Work): Promise<Answer | null> {
  await connected;
  if (state.user === null) throw new ApiError(401, "SIGN_IN", "Sign in first.");
  const entry = { user: state.user, jobId: job.id, farmerName: job.farmerName, action, body, photo, doneAt: Date.now() };
  // Anything already waiting goes first, or the server would see a finish before its start.
  if (of(job.id).length === 0 && !nextToSend(new Set()) && navigator.onLine) {
    try {
      const answer = await deliver(entry, false);
      await remember(entry, answer);
      return answer;
    } catch (error) {
      if (!canWait(error)) throw error;
    }
  }
  const copy = await kept.get<Copy<Job>>(`job:${job.id}`).catch(() => undefined);
  const now = copy && project(copy.value, of(job.id), () => "");
  if (now) checkEntry(now, action, body, action === "start" && (await otherJobRunning(job.id)));
  let seq: number;
  try {
    seq = await outbox.add(entry);
  } catch {
    // No room, or a private window. Never say it is saved when it is not.
    throw new ApiError(0, "NOT_KEPT", "This phone could not save it.");
  }
  void navigator.storage?.persist?.();
  set({ entries: [...state.entries, { ...entry, seq }], offline: state.offline || !navigator.onLine, allSent: false });
  channel?.postMessage("changed");
  void flush();
  return null;
}
async function otherJobRunning(id: number) {
  const list = await kept.get<Copy<List>>("list").catch(() => undefined);
  for (const job of list?.value.jobs ?? []) {
    if (job.id === id) continue;
    // A job finished with signal is newer in its own copy than in the list.
    const copy = await kept.get<Copy<Job>>(`job:${job.id}`).catch(() => undefined);
    if (stageOf(copy && copy.at >= list!.at ? copy.value : job) === "started") return true;
  }
  return false;
}
/** The first entry to send. A refused one holds back its own job, not the work done for other farmers. */
const nextToSend = (skip: Set<number>) =>
  state.entries.find((entry) => !skip.has(entry.jobId) && !of(entry.jobId).some((other) => other.refused));
/** These only mean that the job before it is not put right yet. */
const AFTER_OTHER_JOB = ["FINISH_OTHER_JOB", "MACHINE_ON_OTHER_JOB"];

let running = false;
let again = false;
/** Sends what waits, one by one. Only one open window does it at a time. */
export async function flush(): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  if (state.entries.length === 0 || !navigator.onLine) return;
  running = true;
  let sent = 0;
  try {
    const work = async () => {
      await reload();
      /** Jobs left for the next try. */
      const skip = new Set<number>();
      for (let entry = nextToSend(skip); entry; entry = nextToSend(skip)) {
        set({ sending: true });
        try {
          await remember(entry, await deliver(entry, true));
        } catch (error) {
          if (!(error instanceof ApiError)) throw error;
          if (canWait(error) || error.status === 429) return;
          const held = skip.size > 0 || state.entries.some((other) => other.refused);
          if (error.status >= 500 || error.code === "TRY_AGAIN" || (held && AFTER_OTHER_JOB.includes(error.code))) skip.add(entry.jobId);
          else await change({ ...entry, refused: { code: error.code, message: error.message, fields: error.fields } });
          continue;
        }
        await drop([entry]);
        sent += 1;
      }
    };
    if (navigator.locks) await navigator.locks.request("dharti-outbox", { ifAvailable: true }, (lock) => (lock ? work() : undefined));
    else await work();
  } finally {
    running = false;
    set({ sending: false, allSent: sent > 0 && state.entries.length === 0 });
    if (state.allSent) setTimeout(() => set({ allSent: false }), 6000);
    if (sent > 0) for (const key of ["jobs", "job", "job-cash"]) void queries?.invalidateQueries({ queryKey: [key] });
  }
  if (again) {
    again = false;
    void flush();
  }
}

async function change(entry: Entry) {
  await outbox.put(entry);
  set({ entries: state.entries.map((old) => (old.seq === entry.seq ? entry : old)) });
  channel?.postMessage("changed");
}
async function drop(entries: Entry[]) {
  const gone = new Set(entries.map((entry) => entry.seq));
  for (const seq of gone) await outbox.remove(seq);
  set({ entries: state.entries.filter((entry) => !gone.has(entry.seq)) });
  for (const seq of gone) {
    const url = pictures.get(seq);
    if (url) URL.revokeObjectURL(url);
    pictures.delete(seq);
  }
  channel?.postMessage("changed");
}

/** Sends a refused entry again, with the numbers put right if `body` is given. It keeps the time the work was done. */
export async function resend(entry: Entry, body = entry.body) {
  await change({ ...entry, body, refused: undefined });
  await flush();
}
const STEPS: Action[] = ["start", "finish", "breakdown"];
/** What goes with an entry when it is removed: nothing can follow a start or finish that never happened. */
export const removedWith = (entry: Entry) =>
  STEPS.includes(entry.action) ? of(entry.jobId).filter((other) => other.seq >= entry.seq) : [entry];
export async function discard(entry: Entry) {
  await drop(removedWith(entry));
  for (const key of ["jobs", "job", "job-cash"]) void queries?.invalidateQueries({ queryKey: [key] });
  await flush();
}

/** Tries again when signal may be back. Returns the clean-up. */
export function watch(): () => void {
  const retry = () => {
    if (!navigator.onLine) return;
    if (state.entries.length > 0) void flush();
    else if (state.offline) void queries?.invalidateQueries({ queryKey: ["jobs"] });
  };
  const back = () => {
    set({ offline: false });
    retry();
    void queries?.invalidateQueries({ queryKey: ["jobs"] });
  };
  const lost = () => set({ offline: true });
  const seen = () => document.visibilityState === "visible" && retry();
  const changed = () => void reload();
  const timer = setInterval(retry, 30_000);
  window.addEventListener("online", back);
  window.addEventListener("offline", lost);
  document.addEventListener("visibilitychange", seen);
  channel?.addEventListener("message", changed);
  return () => {
    clearInterval(timer);
    window.removeEventListener("online", back);
    window.removeEventListener("offline", lost);
    document.removeEventListener("visibilitychange", seen);
    channel?.removeEventListener("message", changed);
  };
}
