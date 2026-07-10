export type ClientFetchResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; status?: number };

/** Browser fetch that never throws — safe for background realtime refresh. */
export async function clientFetchJson<T>(
  url: string,
  init?: RequestInit
): Promise<ClientFetchResult<T>> {
  try {
    const res = await fetch(url, {
      ...init,
      cache: init?.cache ?? "no-store",
    });
    let data: T;
    try {
      data = (await res.json()) as T;
    } catch {
      return { ok: false, error: "Invalid response from server", status: res.status };
    }
    if (!res.ok) {
      const message =
        typeof data === "object" &&
        data !== null &&
        "error" in data &&
        typeof (data as { error: unknown }).error === "string"
          ? (data as { error: string }).error
          : `Request failed (${res.status})`;
      return { ok: false, error: message, status: res.status };
    }
    return { ok: true, data };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Failed to fetch";
    return { ok: false, error: message };
  }
}
