import { assertNotSecretKey, tokenFetch } from '../src';

function fakeFetch(statuses: number[] = []) {
  const seen: string[] = [];
  const f = jest.fn(async (_url: string, init?: RequestInit) => {
    seen.push(new Headers(init?.headers).get('authorization') ?? '');
    return new Response('{}', { status: statuses.shift() ?? 200 });
  });
  return { f, seen };
}

describe('tokenFetch', () => {
  it('adds the token, reuses it until near expiry, then refreshes', async () => {
    let now = Date.parse('2026-01-01T00:00:00Z');
    let n = 0;
    const getToken = jest.fn(async () => ({ token: `tst_${++n}`, expires_at: new Date(now + 120_000).toISOString() }));
    const { f, seen } = fakeFetch();
    const fetch = tokenFetch({ getToken, fetch: f, now: () => now, refreshMarginMs: 30_000 });
    await fetch('https://api.example.test/v1/x', { headers: { Authorization: 'Bearer tst_pending', 'X-A': '1' } });
    await fetch('https://api.example.test/v1/x');
    now += 95_000; // inside the refresh margin
    await fetch('https://api.example.test/v1/x');
    expect(seen).toEqual(['Bearer tst_1', 'Bearer tst_1', 'Bearer tst_2']);
    expect(getToken).toHaveBeenCalledTimes(2);
  });

  it('shares one in-flight token request', async () => {
    const getToken = jest.fn(async () => ({ token: 'tst_a', expires_at: '2099-01-01T00:00:00Z' }));
    const { f } = fakeFetch();
    const fetch = tokenFetch({ getToken, fetch: f });
    await Promise.all([fetch('u'), fetch('u'), fetch('u')]);
    expect(getToken).toHaveBeenCalledTimes(1);
  });

  it('retries once with a new token on 401', async () => {
    let n = 0;
    const getToken = jest.fn(async () => ({ token: `tst_${++n}`, expires_at: '2099-01-01T00:00:00Z' }));
    const { f, seen } = fakeFetch([401, 200]);
    const res = await tokenFetch({ getToken, fetch: f })('u');
    expect(res.status).toBe(200);
    expect(seen).toEqual(['Bearer tst_1', 'Bearer tst_2']);
  });

  it('refuses a secret key from the token endpoint', async () => {
    const { f } = fakeFetch();
    const fetch = tokenFetch({ getToken: async () => ({ token: 'sk-live-nope', expires_at: '2099-01-01T00:00:00Z' }), fetch: f });
    await expect(fetch('u')).rejects.toThrow(/secret/);
    expect(f).not.toHaveBeenCalled();
  });
});

describe('assertNotSecretKey', () => {
  it('throws for sk- keys only', () => {
    expect(() => assertNotSecretKey('sk-test-123')).toThrow();
    expect(() => assertNotSecretKey('tst_abc')).not.toThrow();
    expect(() => assertNotSecretKey(undefined)).not.toThrow();
  });
});
