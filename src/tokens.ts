/**
 * Short-lived browser/mobile tokens (`tst_…`).
 *
 * Never ship a secret `sk-` key in an app. Your server calls `POST /v1/tokens` with its secret key
 * and hands the app a short-lived `tst_…` token; the app uses that token with the `talksign` client.
 */

export interface MintedToken {
  /** The short-lived token (`tst_…`). */
  token: string;
  /** ISO 8601 expiry. */
  expires_at: string;
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface TokenFetchOptions {
  /** Gets a fresh token from YOUR server (which mints it with `POST /v1/tokens`). */
  getToken: () => Promise<MintedToken>;
  /** Refresh this long before expiry, in ms (default 30 000). */
  refreshMarginMs?: number;
  /** Underlying fetch (default the global fetch). */
  fetch?: Fetch;
  /** Clock (tests). */
  now?: () => number;
}

/** Throws if `key` is a secret key: those must stay on your server. */
export function assertNotSecretKey(key: string | null | undefined): void {
  if (key && key.startsWith('sk-')) {
    throw new Error(
      'A secret Talksign key (sk-…) must never be shipped in a mobile app. Mint a short-lived token on your ' +
        'server with POST /v1/tokens and use that instead (see the @talksign/react-native README).',
    );
  }
}

/**
 * A `fetch` that adds `Authorization: Bearer <tst_ token>` to every request, fetching a token from
 * your server when needed, refreshing it before it expires, and retrying once on 401 with a new one.
 *
 * ```ts
 * const client = new Talksign({ apiKey: 'tst_pending', fetch: tokenFetch({ getToken }) });
 * ```
 */
export function tokenFetch(opts: TokenFetchOptions): Fetch {
  const margin = opts.refreshMarginMs ?? 30_000;
  const now = opts.now ?? Date.now;
  let current: { token: string; expiresAt: number } | null = null;
  let pending: Promise<string> | null = null;

  const refresh = (): Promise<string> => {
    if (!pending) {
      pending = opts
        .getToken()
        .then((t) => {
          assertNotSecretKey(t.token);
          const expiresAt = Date.parse(t.expires_at);
          current = { token: t.token, expiresAt: Number.isFinite(expiresAt) ? expiresAt : now() + 60_000 };
          return t.token;
        })
        .finally(() => {
          pending = null;
        });
    }
    return pending;
  };

  const token = async (): Promise<string> =>
    current && current.expiresAt - margin > now() ? current.token : refresh();

  return async (input, init = {}) => {
    const f = opts.fetch ?? (globalThis.fetch as Fetch);
    const send = (t: string) => {
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${t}`);
      return f(input, { ...init, headers });
    };
    const res = await send(await token());
    if (res.status !== 401) return res;
    current = null;
    return send(await refresh());
  };
}
