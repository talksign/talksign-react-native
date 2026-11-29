// Offline stand-in for expo-video: records what the player asks for and lets tests fire events.
import * as React from 'react';
import { View } from 'react-native';

type Fn = (e?: any) => void; // eslint-disable-line @typescript-eslint/no-explicit-any

export class FakeVideoPlayer {
  static all: FakeVideoPlayer[] = [];
  src: string | null = null;
  loop = false;
  muted = false;
  playbackRate = 1;
  currentTime = 0;
  timeUpdateEventInterval = 0;
  playing = false;
  log: string[] = [];
  private ls = new Map<string, Set<Fn>>();
  constructor() {
    FakeVideoPlayer.all.push(this);
  }
  replace(source: { uri: string }) {
    this.src = source.uri;
    this.currentTime = 0;
    this.log.push(`replace ${source.uri}`);
  }
  play() {
    this.playing = true;
    this.log.push('play');
  }
  pause() {
    this.playing = false;
    this.log.push('pause');
  }
  addListener(type: string, fn: Fn) {
    if (!this.ls.has(type)) this.ls.set(type, new Set());
    this.ls.get(type)!.add(fn);
    return { remove: () => this.ls.get(type)!.delete(fn) };
  }
  fire(type: string, payload?: unknown) {
    for (const fn of this.ls.get(type) ?? []) fn(payload);
  }
}

export function useVideoPlayer(_source: unknown, setup?: (p: FakeVideoPlayer) => void) {
  const ref = React.useRef<FakeVideoPlayer | null>(null);
  if (!ref.current) {
    ref.current = new FakeVideoPlayer();
    setup?.(ref.current);
  }
  return ref.current;
}

export function VideoView(props: { player: FakeVideoPlayer; style?: unknown; onFirstFrameRender?: () => void }) {
  // Tests call firstFrame() on the player to simulate the native "first frame rendered" callback.
  (props.player as FakeVideoPlayer & { firstFrame?: () => void }).firstFrame = props.onFirstFrameRender;
  return <View testID="fake-video-view" style={props.style as never} />;
}
