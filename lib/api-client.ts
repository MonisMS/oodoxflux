/** What the server said went wrong. `fields` holds a message for each wrong input. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields: Record<string, string> = {}) {
    super(message);
  }
}

/** Calls our API from a screen. Sends JSON and throws ApiError when it fails. */
export async function call<T = unknown>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const { body, method = body === undefined ? "GET" : "POST" } = options;
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
    });
  } catch {
    throw new ApiError(0, "NO_CONNECTION", "No connection. Check your internet and try again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new ApiError(response.status, data?.error?.code ?? "SERVER_ERROR", data?.error?.message ?? "Something went wrong. Try again.", data?.error?.fields);
  return data as T;
}
