// The live side of a phone call. Exotel's Voicebot block opens a WebSocket and sends the farmer's voice in pieces of
// 20 ms. This plays each question, hears when the farmer has finished, and passes the answer on.
// It knows nothing about bookings, and imports nothing, so scripts/phone.mjs can run it on a laptop as well.

export interface Socket {
  send(text: string): void;
  close(): void;
  on(event: "message", work: (data: { toString(): string }) => void): unknown;
  on(event: "close" | "error", work: () => void): unknown;
}
export type TurnIn<Call> = { callId: string; from: string; call: Call | null; /** Raw 8 kHz sound. */ sound?: Uint8Array; keys?: string };
/** `wait` is null when the call is over. */
export type TurnOut<Call> = { call: Call; sound: Uint8Array; wait: { manyKeys: boolean; pauseMs: number; mostMs: number } | null };
export type Answerer<Call> = {
  turn(input: TurnIn<Call>): Promise<TurnOut<Call>>;
  /** Always runs once at the end, also when the farmer hangs up in the middle. */
  end(input: { callId: string; from: string; call: Call | null; sound: Uint8Array }): Promise<void>;
};

const RATE = 8000; // 16-bit, one channel: what Exotel sends when nothing else is asked for
const FRAME = 320; // bytes in 20 ms
const PER_MS = (RATE * 2) / 1000;
/** Exotel drops sound that is sent too far ahead of time. */
const AHEAD_MS = 2000;
const NO_SPEECH_MS = 7000;
const KEYS_MS = 3000;
/** ASSUMPTION: a request takes one or two minutes. Vercel ends a function after 5. */
const LONGEST_MS = 270_000;

const tone = (ms: number, hertz: number, loud: number) => {
  const samples = (RATE * ms) / 1000;
  const out = Buffer.alloc(samples * 2);
  // A soft start and end, so it does not click.
  for (let i = 0; i < samples; i++) out.writeInt16LE(Math.round(loud * Math.min(1, i / 80, (samples - i) / 80) * Math.sin((2 * Math.PI * hertz * i) / RATE)), i * 2);
  return out;
};
const BEEP = tone(300, 800, 9000);
/** Says "still here" while an answer is being read. */
const TICK = tone(60, 440, 2500);

const loudness = (frame: Buffer) => {
  let sum = 0;
  for (let i = 0; i + 1 < frame.length; i += 2) sum += frame.readInt16LE(i) ** 2;
  return Math.sqrt(sum / Math.max(1, frame.length / 2));
};

/** Tells speech from the noise around it. The noise is measured all through the call, so a tractor next to the phone is not taken for a voice. */
export function ear() {
  const levels: number[] = [];
  const loud: boolean[] = [];
  return {
    /** Takes 20 ms and says whether somebody is speaking. */
    hear(frame: Buffer) {
      const level = loudness(frame);
      levels.push(level);
      if (levels.length > 150) levels.shift();
      // The quietest fifth of the last 3 seconds: the gaps between words.
      const floor = [...levels].sort((a, b) => a - b)[Math.floor(levels.length / 5)]!;
      const isLoud = level > Math.max(260, floor * 2.2);
      loud.push(isLoud);
      if (loud.length > 10) loud.shift();
      // A click or a knock is one or two loud frames. A voice is several.
      return { isLoud, speaking: loud.filter(Boolean).length >= 5 };
    },
  };
}

/**
 * Exotel cuts everything after the ? off the address before it connects, and sends it in its first message instead.
 * So `isOurs` gets the token from there, and until it says yes nothing is asked, saved or paid for.
 */
export async function answerCall<Call>(socket: Socket, answerer: Answerer<Call>, isOurs: (token: string) => boolean): Promise<void> {
  const started = Date.now();
  let stream = "", callId = "", from = "";
  let gone = false, refused = false;
  let mark = 0;
  let marked = 0;
  let keys: string[] = [];
  let call: Call | null = null;
  const said: Buffer[] = [];

  const listener = ear();
  /** The last 6 seconds, for a farmer who starts before the beep. */
  const recent: Buffer[] = [];
  let speaking = false;
  /** How many of the newest pieces belong to speech that is going on now. */
  let speechFrames = 0;
  let onFrame: ((frame: Buffer, isLoud: boolean) => void) | null = null;

  // Everything that waits looks again when something happens.
  let wake: () => void = () => undefined;
  const pause = (ms: number) =>
    new Promise<void>((done) => {
      const timer = setTimeout(done, Math.max(0, ms));
      wake = () => (clearTimeout(timer), done());
    });
  let start: () => void;
  const begun = new Promise<void>((done) => (start = done));

  socket.on("message", (data) => {
    let event: { event?: string; stream_sid?: string; start?: { stream_sid?: string; call_sid?: string; from?: string; custom_parameters?: Record<string, unknown> | null }; media?: { payload?: string }; dtmf?: { digit?: string | number }; mark?: { name?: string } };
    try {
      event = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (event.event === "start") {
      if (callId || refused) return;
      if (!isOurs(String(event.start?.custom_parameters?.token ?? ""))) {
        refused = true;
        // Only the names, so a wrong address can be found without writing down a secret.
        console.error("A call without the right token was refused. It sent:", Object.keys(event.start?.custom_parameters ?? {}).join(", ").slice(0, 200) || "nothing");
        return start();
      }
      stream = event.stream_sid ?? event.start?.stream_sid ?? "";
      callId = String(event.start?.call_sid ?? stream).slice(0, 100);
      from = String(event.start?.from ?? "").slice(0, 30);
      start();
    } else if (event.event === "media") {
      const bytes = Buffer.from(event.media?.payload ?? "", "base64");
      for (let at = 0; at + FRAME <= bytes.length; at += FRAME) {
        const frame = bytes.subarray(at, at + FRAME);
        const now = listener.hear(frame);
        recent.push(frame);
        if (recent.length > 300) recent.shift();
        // 300 ms from before it was noticed, so the first sound is not cut off.
        speechFrames = now.speaking ? (speaking ? speechFrames + 1 : 20) : 0;
        speaking = now.speaking;
        onFrame?.(frame, now.isLoud);
      }
    } else if (event.event === "dtmf") {
      const key = String(event.dtmf?.digit ?? "");
      if (/^[0-9*#]$/.test(key)) keys.push(key);
      wake();
    } else if (event.event === "mark") {
      marked = Math.max(marked, Number(event.mark?.name) || 0);
      wake();
    } else if (event.event === "stop") {
      gone = true;
      wake();
    }
  });
  const left = () => {
    gone = true;
    start();
    wake();
  };
  socket.on("close", left);
  socket.on("error", left);

  const send = (message: object) => {
    if (!gone) socket.send(JSON.stringify({ stream_sid: stream, ...message }));
  };
  /** Plays a sound to its end. A key stops it: the farmer already knows the answer. */
  async function play(sound: Uint8Array, canStop = true) {
    const bytes = Buffer.concat([sound, Buffer.alloc((FRAME - (sound.length % FRAME)) % FRAME)]);
    const from = Date.now();
    for (let at = 0; at < bytes.length && !gone; at += FRAME * 5) {
      while (!gone && !(canStop && keys.length > 0) && at / PER_MS - (Date.now() - from) > AHEAD_MS) await pause(at / PER_MS - (Date.now() - from) - AHEAD_MS);
      if (canStop && keys.length > 0) return send({ event: "clear" });
      send({ event: "media", media: { payload: bytes.subarray(at, at + FRAME * 5).toString("base64") } });
    }
    const mine = ++mark;
    send({ event: "mark", mark: { name: String(mine) } });
    // Exotel sends the mark back when the farmer has heard it all. If it does not, the clock decides.
    const latest = from + bytes.length / PER_MS + 1200;
    while (!gone && marked < mine && Date.now() < latest) {
      if (canStop && keys.length > 0) return send({ event: "clear" });
      await pause(latest - Date.now());
    }
  }

  async function listen(wait: NonNullable<TurnOut<Call>["wait"]>): Promise<{ sound?: Uint8Array; keys?: string }> {
    const early = speaking;
    if (keys.length === 0 && !early) {
      await play(BEEP);
      // The end of our own beep can come back from the farmer's phone.
      await pause(120);
    }
    const frames: Buffer[] = early ? recent.slice(-speechFrames) : [];
    let spoke = early, quietMs = 0;
    const began = Date.now();
    onFrame = (frame, isLoud) => {
      if (spoke) frames.push(frame);
      else if (speaking) {
        spoke = true;
        frames.push(...recent.slice(-20));
      }
      quietMs = isLoud ? 0 : quietMs + 20;
      if (spoke && quietMs >= wait.pauseMs) wake();
    };
    try {
      while (!gone) {
        if (keys.length > 0) return { keys: await readKeys(wait.manyKeys) };
        const ms = Date.now() - began;
        if (spoke && (quietMs >= wait.pauseMs || ms >= wait.mostMs)) return { sound: Buffer.concat(frames) };
        if (!spoke && ms >= NO_SPEECH_MS) return {};
        await pause((spoke ? wait.mostMs : NO_SPEECH_MS) - ms);
      }
      return spoke ? { sound: Buffer.concat(frames) } : {};
    } finally {
      onFrame = null;
    }
  }

  /** One key, or a number that ends with # or with a pause. */
  async function readKeys(many: boolean) {
    let last = Date.now(), count = keys.length;
    while (many && !gone && !keys.includes("#") && Date.now() - last < KEYS_MS) {
      await pause(KEYS_MS - (Date.now() - last));
      if (keys.length > count) [last, count] = [Date.now(), keys.length];
    }
    const typed = keys;
    keys = [];
    return many ? typed.join("").split("#")[0]!.replace(/\*/g, "") : typed[0]!;
  }

  /** The answer is being read. A soft tick shows that the line is not dead. */
  async function think<T>(work: Promise<T>): Promise<T> {
    const timer = setInterval(() => send({ event: "media", media: { payload: Buffer.concat([TICK, Buffer.alloc(FRAME * 2)]).toString("base64") } }), 1600);
    try {
      return await work;
    } finally {
      clearInterval(timer);
    }
  }

  await Promise.race([begun, new Promise((done) => setTimeout(done, 10_000))]);
  try {
    if (callId) {
      let next = await think(answerer.turn({ callId, from, call: null }));
      call = next.call;
      while (!gone) {
        await play(next.sound, next.wait !== null);
        if (!next.wait || gone || Date.now() - started > LONGEST_MS) break;
        const answer = await listen(next.wait);
        if (answer.sound) said.push(Buffer.from(answer.sound), Buffer.alloc(FRAME * 25));
        // What was said just before hanging up still counts.
        if (gone && !answer.sound && !answer.keys) break;
        next = await think(answerer.turn({ callId, from, call, ...answer }));
        call = next.call;
        // Keys pressed while we were thinking belong to the question before.
        keys = [];
      }
    }
  } catch (error) {
    console.error("Phone call failed", callId, error instanceof Error ? error.message : error);
  }
  // Exotel goes on to the next block when this closes.
  if (!gone) socket.close();
  if (callId) await answerer.end({ callId, from, call, sound: Buffer.concat(said) });
}
