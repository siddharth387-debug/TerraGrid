export async function readJsonSafe<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();

  if (!contentType.includes('application/json')) {
    const trimmed = text.trim();
    if (trimmed.startsWith('<')) {
      throw new Error(
        `API returned HTML instead of JSON (HTTP ${res.status}). Restart the dev server or check that the API gateway is running.`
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
