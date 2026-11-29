import * as React from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { Animated } from 'react-native';
import { EchoPlayer } from '../src';
import { FakeStream, IDLE, clip } from './fakes';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { FakeVideoPlayer } = require('expo-video') as typeof import('../__mocks__/expo-video');

jest.mock('expo-video');

beforeEach(() => {
  jest.useFakeTimers();
  FakeVideoPlayer.all = [];
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const players = () => FakeVideoPlayer.all.slice(0, 2);
const playing = () => players().find((p) => p.playing);

describe('<EchoPlayer />', () => {
  it('renders two stacked muted players', async () => {
    await render(<EchoPlayer stream={new FakeStream()} />);
    expect(screen.getAllByTestId('fake-video-view')).toHaveLength(2);
    expect(players().every((p) => p.muted && p.timeUpdateEventInterval > 0)).toBe(true);
  });

  it('plays idle, then clips, advancing on playToEnd, then idle again', async () => {
    const s = new FakeStream();
    const states: string[] = [];
    await render(<EchoPlayer stream={s} onStateChange={(st) => states.push(st)} />);
    await act(async () => s.emit('idle', { idle: IDLE }));
    expect(playing()?.src).toBe(IDLE.url);
    expect(playing()?.loop).toBe(true);

    await act(async () => {
      s.emit('clip', { clip: clip('HELLO') });
      s.emit('clip', { clip: clip('WORLD') });
    });
    expect(playing()?.src).toMatch(/HELLO/);
    await act(async () => jest.advanceTimersByTime(200));
    // the other player preloaded WORLD and is paused
    const other = players().find((p) => !p.playing)!;
    expect(other.src).toMatch(/WORLD/);

    await act(async () => playing()!.fire('playToEnd'));
    await act(async () => jest.advanceTimersByTime(200));
    expect(playing()?.src).toMatch(/WORLD/);
    await act(async () => playing()!.fire('playToEnd'));
    await act(async () => jest.advanceTimersByTime(200));
    expect(playing()?.src).toBe(IDLE.url);
    expect(states).toEqual(['signing', 'idle']);
  });

  it('stops ranged segments on timeUpdate and applies in/out speed', async () => {
    const s = new FakeStream();
    await render(<EchoPlayer stream={s} />);
    await act(async () =>
      s.emit('clip', {
        clip: clip('HI', { in_url: 'https://x.test/in.mp4', out_url: 'https://x.test/out.mp4', active_start_s: 0.25, active_end_s: 0.9, in_out_speed: 2 }),
      }),
    );
    expect(playing()?.src).toBe('https://x.test/in.mp4');
    expect(playing()?.playbackRate).toBe(2);
    await act(async () => playing()!.fire('playToEnd'));
    await act(async () => jest.advanceTimersByTime(200));
    const main = playing()!;
    expect(main.src).toMatch(/HI\.mp4/);
    expect(main.currentTime).toBe(0.25);
    await act(async () => jest.advanceTimersByTime(200));
    await act(async () => main.fire('timeUpdate', { currentTime: 0.95 }));
    await act(async () => jest.advanceTimersByTime(200));
    expect(playing()?.src).toBe('https://x.test/out.mp4');
  });

  it('shows captions when asked', async () => {
    const s = new FakeStream();
    await render(<EchoPlayer stream={s} captions="gloss" />);
    await act(async () => s.emit('clip', { clip: clip('THANK-YOU') }));
    expect(screen.getByTestId('talksign-echo-player-caption')).toHaveTextContent('THANK-YOU');
  });

  it('interrupt fades back to idle and drops queued clips', async () => {
    const s = new FakeStream();
    await render(<EchoPlayer stream={s} captions="gloss" />);
    await act(async () => {
      s.emit('idle', { idle: IDLE });
      s.emit('clip', { clip: clip('A') });
      s.emit('clip', { clip: clip('B') });
    });
    await act(async () => s.interrupt());
    await act(async () => jest.advanceTimersByTime(200));
    expect(playing()?.src).toBe(IDLE.url);
    expect(screen.queryByTestId('talksign-echo-player-caption')).toBeNull();
  });

  it('reports a native error and skips ahead', async () => {
    const s = new FakeStream();
    const onError = jest.fn();
    await render(<EchoPlayer stream={s} onError={onError} />);
    await act(async () => {
      s.emit('clip', { clip: clip('A') });
      s.emit('clip', { clip: clip('B') });
    });
    await act(async () => jest.advanceTimersByTime(200));
    await act(async () => playing()!.fire('statusChange', { status: 'error', error: { message: 'bad' } }));
    await act(async () => jest.advanceTimersByTime(200));
    expect(onError).toHaveBeenCalledWith(expect.any(Error));
    expect(playing()?.src).toMatch(/B\.mp4/);
  });

  it('detaches from the stream on unmount', async () => {
    const s = new FakeStream();
    const r = await render(<EchoPlayer stream={s} />);
    expect(s.listenerCount()).toBe(4);
    await r.unmount();
    expect(s.listenerCount()).toBe(0);
  });
});

describe('<EchoPlayer /> first paint', () => {
  // Animated (native driver) does not run in Jest: check the fade targets the player asks for.
  const targets = () => {
    const spy = jest.spyOn(Animated, 'timing');
    return () => spy.mock.calls.map((c) => (c[1] as { toValue: number }).toValue);
  };

  it('loads a known idle clip on mount, before any stream event', async () => {
    await render(<EchoPlayer stream={new FakeStream()} idle={IDLE.url} />);
    expect(playing()?.src).toBe(IDLE.url);
  });

  it('shows the poster at once and keeps the videos hidden until the first frame renders', async () => {
    const calls = targets();
    await render(<EchoPlayer stream={new FakeStream()} idle={IDLE} poster="https://cdn.test/arthur.jpg" />);
    expect(screen.getByTestId('talksign-echo-player-poster').props.source).toEqual({
      uri: 'https://cdn.test/arthur.jpg',
    });
    await act(async () => jest.advanceTimersByTime(300));
    expect(calls().every((v) => v === 0)).toBe(true);
    const front = players().find((p) => p.playing) as unknown as { firstFrame: () => void };
    await act(async () => front.firstFrame());
    expect(calls().slice(-2)).toContain(1);
  });

  it('without a poster the idle loop fades in as soon as it plays', async () => {
    const calls = targets();
    await render(<EchoPlayer stream={new FakeStream()} idle={IDLE} />);
    expect(calls()).toContain(1);
  });

  it('falls back to readyToPlay when expo-video has no onFirstFrameRender', async () => {
    const calls = targets();
    await render(<EchoPlayer stream={new FakeStream()} idle={IDLE} poster="https://cdn.test/arthur.jpg" />);
    await act(async () => players().find((p) => p.playing)!.fire('statusChange', { status: 'readyToPlay' }));
    expect(calls()).not.toContain(1);
    await act(async () => jest.advanceTimersByTime(1000));
    expect(calls().slice(-2)).toContain(1);
  });
});
