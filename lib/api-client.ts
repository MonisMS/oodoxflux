import type { MachineReason } from "@/shared/schemas/board";

/** What the server said went wrong. `fields` holds a message for each wrong input. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields: Record<string, string> = {}, public reasons: MachineReason[] = []) {
    super(message);
  }
}

const noConnection = () => new ApiError(0, "NO_CONNECTION", "No connection. Check your internet and try again.");

/** Calls our API from a screen. Sends JSON, or a photo as it is, and throws ApiError when it fails. */
export async function call<T = unknown>(path: string, options: { method?: string; body?: unknown; headers?: Record<string, string>; timeout?: number } = {}): Promise<T> {
  const { body, method = body === undefined ? "GET" : "POST", timeout } = options;
  const photo = body instanceof Blob;
  // On a very weak signal a request can hang for minutes.
  const signal = timeout === undefined ? undefined : AbortSignal.timeout?.(timeout);
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      signal,
      headers: { ...(body === undefined ? {} : { "Content-Type": photo ? body.type : "application/json" }), ...options.headers },
      ...(body === undefined ? {} : { body: photo ? body : JSON.stringify(body) }),
    });
  } catch {
    throw noConnection();
  }
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new ApiError(response.status, data?.error?.code ?? "SERVER_ERROR", data?.error?.message ?? "Something went wrong. Try again.", data?.error?.fields, data?.error?.reasons);
  // Our API always answers with JSON. Anything else was cut off, or came from a Wi-Fi sign-in page.
  if (data === null) throw noConnection();
  return data as T;
}
