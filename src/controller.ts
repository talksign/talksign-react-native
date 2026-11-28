import { clipSegments, type Segment } from './segments';
import type { ClipLike, EchoStreamLike, IdleClipLike } from './types';

export type SlotIndex = 0 | 1;

/** Native side of the player: two stacked video players driven by the controller. */
export interface VideoDriver {
  /** Load `seg` into a slot (source, loop, rate, seek to `seg.start`). Paused afterwards. */
  load(slot: SlotIndex, seg: Segment): void;
  play(slot: SlotIndex): void;
  pause(slot: SlotIndex): void;
}

export type CaptionMode = false | 'gloss' | 'text';

export interface ControllerOptions {
  /** Crossfade between segments in ms (default 150). */
  crossfadeMs?: number;
  /** `'gloss'` (the sign word), `'text'` (the sentence) or false (default). */
  captions?: CaptionMode;
  onError?: (err: unknown) => void;
}

/** What the view renders: which slot is on top, its opacity targets and the caption. */
export interface PlayerView {
  front: SlotIndex;
  /** Opacity target per slot (the view animates to it over `crossfadeMs`). */
  opacity: [number, number];
  caption: string;
  state: 'idle' | 'signing';
}

/**
 * Platform-independent playback logic (same as the browser `EchoPlayer` in `talksign/player`):
 * one slot plays while the other preloads the next segment; they swap with a crossfade; the
 * idle loop plays whenever nothing is queued. The React component plugs in a `VideoDriver`.
 */
export class PlaybackController {
  state: 'idle' | 'signing' = 'idle';
  readonly crossfadeMs: number;

  private readonly captions: CaptionMode;
  private readonly onError?: (err: unknown) => void;
  private driver: VideoDriver;
  private slots: [Segment | null, Segment | null] = [null, null];
  private done: [boolean, boolean] = [false, false];
  private front: SlotIndex = 0;
  private opacity: [number, number] = [0, 0];
  private caption = '';
  private queue: Segment[] = [];
  private idleClip: IdleClipLike | null = null;
  private sentenceText = '';
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(v: PlayerView) => void>();
  private unsubs: (() => void)[] = [];
  private destroyed = false;

  constructor(driver: VideoDriver, opts: ControllerOptions = {}) {
    this.driver = driver;
    this.crossfadeMs = opts.crossfadeMs ?? 150;
    this.captions = opts.captions ?? false;
    this.onError = opts.onError;
  }

  /** Swap the native driver (e.g. after a remount). */
  setDriver(driver: VideoDriver): void {
    this.driver = driver;
  }

  /** Plays everything the stream emits. Returns a function that detaches it. */
  attach(stream: EchoStreamLike): () => void {
    const offs = [
      stream.on('sentence', (e: { text: string }) => {
        this.sentenceText = e.text;
      }),
      stream.on('clip', (e: { clip: ClipLike }) => this.enqueueClip(e.clip)),
      stream.on('idle', (e: { idle: IdleClipLike | null }) => {
        if (e.idle) this.setIdle(e.idle);
      }),
      stream.on('interrupted', () => this.interrupt()),
    ];
    if (stream.idle) this.setIdle(stream.idle);
    const detach = () => offs.forEach((f) => f());
    this.unsubs.push(detach);
    return detach;
  }

  /** Subscribe to view changes. */
  subscribe(fn: (v: PlayerView) => void): () => void {
    this.listeners.add(fn);
    fn(this.view);
    return () => this.listeners.delete(fn);
  }

  get view(): PlayerView {
    return { front: this.front, opacity: [...this.opacity] as [number, number], caption: this.caption, state: this.state };
  }

  /** The segment on screen now. */
  get current(): Segment | null {
    return this.slots[this.front];
  }

  /** Segments still waiting to play. */
  get queued(): number {
    return this.queue.length;
  }

  enqueueClip(clip: ClipLike): void {
    const caption = this.captions === 'text' ? this.sentenceText : clip.letter ?? clip.gloss;
    this.enqueue(clipSegments(clip, caption));
  }

  enqueue(segs: Segment[]): void {
    if (this.destroyed || !segs.length) return;
    this.queue.push(...segs);
    if (this.state === 'idle') this.advance();
    else this.preloadNext();
  }

  /** Sets the rest-pose loop (played when nothing is queued). */
  setIdle(idle: IdleClipLike): void {
    const changed = this.idleClip?.url !== idle.url;
    this.idleClip = idle;
    if (changed && this.state === 'idle' && !this.queue.length) this.showIdle();
  }

  /** Drops queued clips and fades back to the idle loop. */
  interrupt(): void {
    this.queue = [];
    this.state = 'idle';
    this.showIdle();
    this.notify();
  }

  /** The native player of `slot` finished (or passed `seg.end`). */
  onEnd(slot: SlotIndex): void {
    const seg = this.slots[slot];
    if (slot !== this.front || !seg || seg.loop || this.done[slot]) return;
    this.done[slot] = true; // end and time updates may both report: advance once
    this.advance();
  }

  /** Position report from the native player; ends ranged segments at `seg.end`. */
  onTime(slot: SlotIndex, seconds: number): void {
    const seg = this.slots[slot];
    if (seg?.end !== undefined && seconds >= seg.end) this.onEnd(slot);
  }

  /** The native player of `slot` failed: report it and skip ahead. */
  onFail(slot: SlotIndex, err: unknown): void {
    this.onError?.(err);
    this.onEnd(slot);
  }

  destroy(): void {
    this.destroyed = true;
    this.unsubs.forEach((f) => f());
    this.unsubs = [];
    if (this.fadeTimer) clearTimeout(this.fadeTimer);
    this.listeners.clear();
    for (const s of [0, 1] as SlotIndex[]) this.safe(() => this.driver.pause(s));
  }

  // --- internals ---

  private get back(): SlotIndex {
    return (1 - this.front) as SlotIndex;
  }

  private safe(fn: () => void) {
    try {
      fn();
    } catch (e) {
      this.onError?.(e);
    }
  }

  private load(slot: SlotIndex, seg: Segment) {
    this.slots[slot] = seg;
    this.done[slot] = false;
    this.safe(() => this.driver.load(slot, seg));
  }

  private preloadNext() {
    const next = this.queue[0];
    // The back slot is still fading out during a crossfade; preload once the fade is over.
    if (!next || this.state !== 'signing' || this.fadeTimer) return;
    if (this.slots[this.back] !== next) this.load(this.back, next);
  }

  private swapIn(seg: Segment) {
    const back = this.back;
    if (this.slots[back] !== seg) this.load(back, seg);
    const prev = this.front;
    this.front = back;
    this.safe(() => this.driver.play(back));
    this.opacity[back] = 1;
    this.caption = seg.loop ? '' : this.captions ? seg.caption ?? '' : '';
    this.notify();
    if (this.fadeTimer) clearTimeout(this.fadeTimer);
    this.fadeTimer = setTimeout(() => {
      this.fadeTimer = null;
      if (this.destroyed || this.front !== back) return;
      this.opacity[prev] = 0;
      this.safe(() => this.driver.pause(prev));
      this.notify();
      this.preloadNext();
    }, this.crossfadeMs);
  }

  private advance() {
    if (this.destroyed) return;
    const seg = this.queue.shift();
    if (!seg) {
      this.state = 'idle';
      this.showIdle();
      this.notify();
      return;
    }
    this.state = 'signing';
    this.swapIn(seg);
  }

  private showIdle() {
    this.caption = '';
    if (!this.idleClip) return;
    const cur = this.slots[this.front];
    if (cur?.src === this.idleClip.url && cur.loop) return;
    this.swapIn({ src: this.idleClip.url, loop: true });
  }

  private notify() {
    const v = this.view;
    for (const fn of this.listeners) fn(v);
  }
}
