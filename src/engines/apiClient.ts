/**
 * Zero-Error Full-Stack API Client (`LIVE API | DETERMINISTIC TWIN`)
 *
 * Never fires blind `http://localhost` requests on static GitHub Pages or ephemeral
 * static test servers (`0` failed requests, `0` CSP violations). Activates live
 * same-origin `/api/v1/*` requests only when explicitly enabled via `?api=live`.
 */

export type QuantApiMode = 'live' | 'deterministic-twin';

export function resolveInitialApiMode(): QuantApiMode {
  if (typeof window === 'undefined') return 'deterministic-twin';
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('api') === 'live') return 'live';
  } catch {
    // Ignore URL parse edge cases
  }
  return 'deterministic-twin';
}

export async function postQuantApiOrFallback<TReq, TRes>(
  path: string,
  payload: TReq,
  deterministicFallback: (req: TReq) => TRes,
  mode: QuantApiMode = resolveInitialApiMode(),
): Promise<{ data: TRes; source: QuantApiMode }> {
  if (mode !== 'live' || typeof fetch !== 'function') {
    return { data: deterministicFallback(payload), source: 'deterministic-twin' };
  }
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      return { data: deterministicFallback(payload), source: 'deterministic-twin' };
    }
    const json = (await res.json()) as TRes;
    return { data: json, source: 'live' };
  } catch {
    return { data: deterministicFallback(payload), source: 'deterministic-twin' };
  }
}
