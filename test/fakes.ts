import type { ClipLike, EchoStreamLike, IdleClipLike } from '../src/types';

type Fn = (e: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Minimal offline EchoStream stand-in: tests emit events by hand. */
export class FakeStream implements EchoStreamLike {
  idle: IdleClipLike | null = null;
  pushed: string[] = [];
  flushed = 0;
  interrupted = 0;
  closed = false;
  private ls = new Map<string, Set<Fn>>();
  on(type: string, fn: Fn) {
    if (!this.ls.has(type)) this.ls.set(type, new Set());
    this.ls.get(type)!.add(fn);
    return () => this.ls.get(type)!.delete(fn);
  }
  emit(type: string, payload: Record<string, unknown> = {}) {
    for (const fn of this.ls.get(type) ?? []) fn({ type, ...payload });
  }
  listenerCount() {
    let n = 0;
    for (const s of this.ls.values()) n += s.size;
    return n;
  }
  pushText(c: string) {
    this.pushed.push(c);
  }
  flush() {
    this.flushed++;
  }
  interrupt() {
    this.interrupted++;
    this.emit('interrupted');
  }
  async close() {
    this.closed = true;
  }
}

export const clip = (gloss: string, extra: Partial<ClipLike> = {}): ClipLike => ({
  gloss,
  letter: null,
  url: `https://cdn.example.test/${gloss}.mp4`,
  in_url: null,
  out_url: null,
  active_start_s: null,
  active_end_s: null,
  in_out_speed: null,
  ...extra,
});

export const IDLE = { url: 'https://cdn.example.test/_IDLE.mp4', expires_at: '2099-01-01T00:00:00Z' };
