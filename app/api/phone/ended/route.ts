import { publicApi } from "@/server/api";
import { checkPhoneSecret } from "@/server/phone/secret";
import { callEnded } from "@/server/phone/turn";

/** Exotel's Passthru block asks this after every call. A call that never reached us becomes a missed call for the office. */
export const GET = publicApi(async (request) => {
  checkPhoneSecret(request);
  const query = new URL(request.url).searchParams;
  const callId = query.get("CallSid")?.slice(0, 100);
  if (callId) await callEnded(callId, query.get("CallFrom") ?? query.get("From") ?? "");
});
