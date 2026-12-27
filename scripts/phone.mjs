// The phone line on a laptop. On Vercel the app does this itself (app/api/phone), but `next dev` cannot open WebSockets.
//   npm run phone                 with the app running. It opens a tunnel, and writes the addresses for Exotel to .local-uploads/phone-address.txt
//   npm run phone -- 3197         when the app is not on port 3000
//   npm run phone -- 3197 local   without a tunnel, for scripts/test-phone.mjs
import { spawn } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { answerCall } from "../server/phone/line.ts";

const app = `http://127.0.0.1:${process.argv[2] ?? 3000}`;
const PORT = 3198;
const secret = process.env.PHONE_LINE_SECRET ?? "";
if (secret.length < 16) throw new Error("Set PHONE_LINE_SECRET in .env.local first: at least 16 random characters");
const hash = (text) => createHash("sha256").update(text).digest();
const isOurs = (token) => timingSafeEqual(hash(token), hash(secret));

const ask = async (input) => {
  const response = await fetch(`${app}/api/phone/turn`, {
    method: "POST", signal: AbortSignal.timeout(60_000),
    headers: { "Content-Type": "application/json", authorization: `Bearer ${secret}` },
    body: JSON.stringify({ ...input, sound: input.sound && Buffer.from(input.sound).toString("base64") }),
  });
  if (!response.ok) throw new Error(`The app answered ${response.status}`);
  return response.json();
};
const answerer = {
  turn: async (input) => {
    const before = Date.now();
    const result = await ask(input);
    // No numbers and no words: only how the call goes.
    console.log(`  ${input.call?.ask ?? "start"} -> ${result.call.ask ?? "end"} (${Date.now() - before} ms)`);
    return { ...result, sound: Buffer.from(result.sound, "base64") };
  },
  end: (input) => ask({ ...input, ended: true }),
};

const server = createServer(async (request, response) => {
  // Exotel's Passthru block, sent on to the app. Nothing else of the app is reachable through the tunnel.
  const url = new URL(request.url, app);
  if (url.pathname !== "/api/phone/ended" || !isOurs(url.searchParams.get("token") ?? "")) return response.writeHead(404).end();
  const result = await fetch(app + url.pathname + url.search).catch(() => null);
  response.writeHead(result?.status ?? 502).end();
});
const sockets = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
server.on("upgrade", (request, socket, head) => {
  if (new URL(request.url, app).pathname !== "/api/phone") return socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
  sockets.handleUpgrade(request, socket, head, (ws) => {
    console.log("A call came in", new Date().toLocaleTimeString("en-IN"));
    answerCall(ws, answerer, isOurs).then(() => console.log("The call ended"), (error) => console.error("The call was not saved:", error.message));
  });
});
server.listen(PORT, "127.0.0.1", () => console.log(`The phone line is ready on port ${PORT}`));

if (process.argv[3] !== "local") {
  const tunnel = spawn("cloudflared", ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${PORT}`], { stdio: ["ignore", "ignore", "pipe"] });
  tunnel.on("error", () => console.error("cloudflared is not installed, so Exotel cannot reach this laptop"));
  let seen = false;
  tunnel.stderr.on("data", (data) => {
    const host = /https:\/\/([a-z0-9-]+\.trycloudflare\.com)/.exec(data)?.[1];
    if (!host || seen) return;
    seen = true;
    mkdirSync(".local-uploads", { recursive: true });
    writeFileSync(".local-uploads/phone-address.txt", `Voicebot block:\nwss://${host}/api/phone?token=${secret}\n\nPassthru block:\nhttps://${host}/api/phone/ended?token=${secret}\n`);
    console.log("The addresses for Exotel are in .local-uploads/phone-address.txt. They change every time this starts.");
  });
  const stop = () => (tunnel.kill(), process.exit());
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
