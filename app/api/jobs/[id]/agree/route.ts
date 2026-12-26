import { api, readBody, readId } from "@/server/api";
import { withTransaction } from "@/server/db";
import { agreeJob } from "@/server/jobs";
import { storeSignature } from "@/server/jobs/photos";
import { jobAgreeSchema } from "@/shared/schemas/jobs";

export const POST = api<RouteContext<"/api/jobs/[id]/agree">>(["operator"], async ({ request, user, context }) => {
  const id = await readId(context.params);
  const input = await readBody(request, jobAgreeSchema);
  const signaturePath = input.signatureDataUrl ? await storeSignature(id, input.signatureDataUrl) : undefined;
  return withTransaction((tx) =>
    agreeJob(tx, id, user, { method: signaturePath ? "signature" : "checkbox", signaturePath }),
  );
});
