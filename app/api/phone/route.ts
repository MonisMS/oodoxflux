import { upgradeWebSocket, waitUntil } from "@vercel/functions";
import { publicApi } from "@/server/api";
import { AppError } from "@/server/errors";
import { answerCall } from "@/server/phone/line";
import { isPhoneSecret } from "@/server/phone/secret";
import { answerer } from "@/server/phone/turn";

/** A call lasts as long as this at most. */
export const maxDuration = 300;

/**
 * Exotel's Voicebot block opens a WebSocket here for every call: wss://…/api/phone?token=PHONE_LINE_SECRET
 * It works on Vercel. `next dev` cannot open WebSockets, so on a laptop use npm run phone.
 */
export const GET = publicApi(async (request) => {
  // The token itself comes in the first message: see answerCall.
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket" || !process.env.PHONE_LINE_SECRET) throw new AppError(404, "NOT_FOUND", "There is nothing here.");
  return upgradeWebSocket((socket) => {
    // Not waited for: the call goes on after this answer. What is saved at the end still has to finish.
    waitUntil(answerCall(socket, answerer, isPhoneSecret));
  });
});
