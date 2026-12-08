export async function readJsonSafe<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();

  if (!contentType.includes('application/json')) {
    const trimmed = text.trim();
    if (trimmed.startsWith('<')) {
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        throw new Error(
          `Gateway temporarily unavailable (HTTP ${res.status}) — the server may be deploying or waking up. Please wait 15–30 seconds and retry.`
        );
      }
      throw new Error(
        `API returned HTML instead of JSON (HTTP ${res.status}). Check that the API gateway is running.`
      );
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error(`Unexpected response from server (HTTP ${res.status}).`);
    }
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Malformed JSON payload received from server (HTTP ${res.status}).`);
  }
}
