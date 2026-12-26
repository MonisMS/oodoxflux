import { api, readBody, readId } from "@/server/api";
import { getDb, withTransaction } from "@/server/db";
import { agreeJob, checkAgreeAllowed } from "@/server/jobs";
import { storeSignature } from "@/server/jobs/photos";
import { jobAgreeSchema } from "@/shared/schemas/jobs";

export const POST = api<RouteContext<"/api/jobs/[id]/agree">>(["operator"], async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, jobAgreeSchema);
  const needsWrite = await checkAgreeAllowed(getDb(), id, user);
  const signaturePath = needsWrite && input.signatureDataUrl ? await storeSignature(id, input.signatureDataUrl) : undefined;
  return withTransaction((tx) =>
    agreeJob(tx, id, user, { method: signaturePath ? "signature" : "checkbox", signaturePath }),
  );
});
