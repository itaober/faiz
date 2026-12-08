interface IRetryOptions {
  retries?: number;
  initialDelay?: number;
  maxDelay?: number;
  /** Per attempt, so a connection that goes quiet fails over instead of holding a render or a save. */
  timeoutMs?: number;
  retryOn?: (res: Response) => boolean;
}

const defaultRetryOn = (res: Response) => res.status === 429 || res.status >= 500;

/** Retry-After is either seconds or an HTTP date; undefined when it is neither. */
const parseRetryAfter = (value: string | null) => {
  if (!value?.trim()) {
    return undefined;
  }
  const seconds = Number(value);
  if (Number.isFinite(seconds)) {
    return Math.max(0, seconds * 1000);
  }
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  options: IRetryOptions = {},
): Promise<Response> {
  const {
    retries = 3,
    initialDelay = 1000,
    maxDelay = 10000,
    timeoutMs = 10_000,
    retryOn = defaultRetryOn,
  } = options;
  // The query can carry a signature; the path is enough to find the object.
  const target = `${init.method ?? 'GET'} ${url.split('?')[0]}`;

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    let delay = Math.min(initialDelay * 2 ** attempt, maxDelay);

    try {
      const res = await fetch(url, { ...init, signal });
      if (!retryOn(res) || attempt === retries) {
        return res;
      }
      delay = Math.min(parseRetryAfter(res.headers.get('Retry-After')) ?? delay, maxDelay);
      await res.body?.cancel();
      console.warn('[fetch-with-retry] retrying', {
        target,
        status: res.status,
        attempt: attempt + 1,
        delayMs: delay,
      });
    } catch (error) {
      if (init.signal?.aborted) {
        throw error;
      }
      lastError = error;
      if (attempt === retries) {
        break;
      }
      console.warn('[fetch-with-retry] retrying', {
        target,
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
        attempt: attempt + 1,
        delayMs: delay,
      });
    }
    await sleep(delay);
  }

  throw new Error(`[fetch-with-retry] ${target} failed after ${retries + 1} attempts`, {
    cause: lastError,
  });
}
