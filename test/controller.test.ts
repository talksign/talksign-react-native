import { PlaybackController, type SlotIndex, type VideoDriver } from '../src/controller';
import { clipSegments, type Segment } from '../src/segments';
import { FakeStream, IDLE, clip } from './fakes';

function rec() {
  const calls: string[] = [];
  const loaded: [Segment | null, Segment | null] = [null, null];
  const driver: VideoDriver = {
    load: (s: SlotIndex, seg) => {
      loaded[s] = seg;
      calls.push(`load${s} ${seg.src.split('/').pop()}`);
    },
    play: (s) => calls.push(`play${s}`),
    pause: (s) => calls.push(`pause${s}`),
  };
  return { driver, calls, loaded };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('clipSegments', () => {
  it('splits in / main range / out', () => {
    const segs = clipSegments(
      clip('HELLO', { in_url: 'https://x.test/in.mp4', out_url: 'https://x.test/out.mp4', active_start_s: 0.2, active_end_s: 1.1, in_out_speed: 1.5 }),
      'HELLO',
    );
    expect(segs).toEqual([
      { src: 'https://x.test/in.mp4', rate: 1.5, caption: 'HELLO' },
      { src: 'https://cdn.example.test/HELLO.mp4', start: 0.2, end: 1.1, caption: 'HELLO' },
      { src: 'https://x.test/out.mp4', rate: 1.5, caption: 'HELLO' },
    ]);
  });
  it('plays whole clip without transitions, skips missing url', () => {
    expect(clipSegments(clip('A'))).toHaveLength(1);
    expect(clipSegments(clip('B', { url: null }))).toEqual([]);
  });
});

describe('PlaybackController', () => {
  it('plays idle loop, then clips in order with preloading and crossfade', () => {
    const { driver, calls } = rec();
    const c = new PlaybackController(driver, { crossfadeMs: 150 });
    const s = new FakeStream();
    c.attach(s);
    s.emit('idle', { idle: IDLE });
    expect(c.current).toEqual({ src: IDLE.url, loop: true });
    expect(c.state).toBe('idle');
    const idleSlot = c.view.front;

    s.emit('clip', { clip: clip('HELLO') });
    s.emit('clip', { clip: clip('WORLD') });
    expect(c.state).toBe('signing');
    expect(c.current?.src).toMatch(/HELLO/);
    expect(c.view.front).not.toBe(idleSlot);
    // after the crossfade the old (idle) slot is paused and WORLD preloads into it
    jest.advanceTimersByTime(150);
    expect(c.view.opacity[idleSlot]).toBe(0);
    expect(calls.slice(-2)).toEqual([`pause${idleSlot}`, `load${idleSlot} WORLD.mp4`]);

    c.onEnd(c.view.front);
    expect(c.current?.src).toMatch(/WORLD/);
    jest.advanceTimersByTime(150);
    c.onEnd(c.view.front);
    // queue empty -> back to idle
    expect(c.state).toBe('idle');
    expect(c.current).toEqual({ src: IDLE.url, loop: true });
  });

  it('advances once even if end and time updates both report', () => {
    const { driver } = rec();
    const c = new PlaybackController(driver);
    c.enqueue([{ src: 'https://x.test/a.mp4', end: 1 }, { src: 'https://x.test/b.mp4' }, { src: 'https://x.test/c.mp4' }]);
    const f = c.view.front;
    c.onTime(f, 0.5);
    expect(c.current?.src).toMatch(/a\.mp4/);
    c.onTime(f, 1.01);
    c.onEnd(f);
    expect(c.current?.src).toMatch(/b\.mp4/);
    expect(c.queued).toBe(1);
  });

  it('ignores end events from the back slot and from loops', () => {
    const { driver } = rec();
    const c = new PlaybackController(driver);
    c.setIdle(IDLE);
    c.onEnd(c.view.front);
    expect(c.current?.loop).toBe(true);
    c.enqueue([{ src: 'https://x.test/a.mp4' }]);
    c.onEnd((1 - c.view.front) as SlotIndex);
    expect(c.current?.src).toMatch(/a\.mp4/);
  });

  it('interrupt drops the queue and returns to idle', () => {
    const { driver } = rec();
    const c = new PlaybackController(driver);
    const s = new FakeStream();
    c.attach(s);
    s.emit('idle', { idle: IDLE });
    s.emit('clip', { clip: clip('A') });
    s.emit('clip', { clip: clip('B') });
    s.interrupt();
    expect(c.queued).toBe(0);
    expect(c.state).toBe('idle');
    expect(c.current?.src).toBe(IDLE.url);
  });

  it('captions: gloss, letter and sentence text', () => {
    const { driver } = rec();
    const g = new PlaybackController(driver, { captions: 'gloss' });
    g.enqueueClip(clip('HELLO'));
    expect(g.view.caption).toBe('HELLO');
    const l = new PlaybackController(driver, { captions: 'gloss' });
    l.enqueueClip(clip('fs-K', { letter: 'K' }));
    expect(l.view.caption).toBe('K');
    const t = new PlaybackController(driver, { captions: 'text' });
    const s = new FakeStream();
    t.attach(s);
    s.emit('sentence', { index: 0, text: 'Hello there.' });
    s.emit('clip', { clip: clip('HELLO') });
    expect(t.view.caption).toBe('Hello there.');
    const off = new PlaybackController(driver);
    off.enqueueClip(clip('HELLO'));
    expect(off.view.caption).toBe('');
  });

  it('reports failures and skips ahead', () => {
    const { driver } = rec();
    const onError = jest.fn();
    const c = new PlaybackController(driver, { onError });
    c.enqueue([{ src: 'https://x.test/a.mp4' }, { src: 'https://x.test/b.mp4' }]);
    c.onFail(c.view.front, new Error('boom'));
    expect(onError).toHaveBeenCalled();
    expect(c.current?.src).toMatch(/b\.mp4/);
  });

  it('detach and destroy stop listening', () => {
    const { driver } = rec();
    const c = new PlaybackController(driver);
    const s = new FakeStream();
    const detach = c.attach(s);
    expect(s.listenerCount()).toBe(4);
    detach();
    expect(s.listenerCount()).toBe(0);
    c.attach(s);
    c.destroy();
    expect(s.listenerCount()).toBe(0);
    c.enqueue([{ src: 'https://x.test/a.mp4' }]);
    expect(c.current).toBeNull();
  });

  it('uses the stream idle clip it already has', () => {
    const { driver } = rec();
    const c = new PlaybackController(driver);
    const s = new FakeStream();
    s.idle = IDLE;
    c.attach(s);
    expect(c.current?.src).toBe(IDLE.url);
  });
});
