export class ApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** fetch that turns a lost connection or an error reply into an ApiError. Status 0 means the server was not reached. */
export async function request(path: string, method = "GET", body?: unknown) {
  const response = await fetch(`/api/${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => { throw new ApiError("Could not reach Twiggy Genie. Check your connection and try again.", 0); });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(data.error ?? "Something went wrong at our end. Try again in a moment.", response.status, data.code);
  }
  return response;
}

export const api = async <T>(path: string, method?: string, body?: unknown): Promise<T> =>
  // a hotel wifi page, for example, answers 200 with something that is not ours
  (await request(path, method, body)).json().catch(() => { throw new ApiError("Could not read the reply. Check your connection and try again.", 0); });
