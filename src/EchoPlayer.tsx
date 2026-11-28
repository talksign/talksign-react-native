import * as React from 'react';
import { Animated, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useVideoPlayer, VideoView, type VideoPlayer, type VideoContentFit } from 'expo-video';
import { PlaybackController, type CaptionMode, type PlayerView, type SlotIndex, type VideoDriver } from './controller';
import type { Segment } from './segments';
import type { EchoStreamLike } from './types';

export interface EchoPlayerProps {
  /** The live stream to play (from `useEchoStream()` or `client.echo.stream()`). */
  stream: EchoStreamLike | null | undefined;
  /** Crossfade between segments in ms (default 150). */
  crossfadeMs?: number;
  /** Show captions: `'gloss'` (the sign word), `'text'` (the sentence) or false (default). */
  captions?: CaptionMode;
  /** How the video fills the view (default `contain`). */
  contentFit?: VideoContentFit;
  /** Background behind the videos (default transparent). */
  background?: string;
  style?: StyleProp<ViewStyle>;
  /** Playback problems (a clip failed to load); playback skips ahead. */
  onError?: (err: unknown) => void;
  /** Called with `'idle'` / `'signing'` when the state changes. */
  onStateChange?: (state: 'idle' | 'signing') => void;
  testID?: string;
}

/** How often the native players report their position, in seconds (ranged segments stop on time). */
const TIME_INTERVAL_S = 0.05;

function loadInto(p: VideoPlayer, seg: Segment) {
  p.pause();
  p.loop = Boolean(seg.loop);
  p.muted = true;
  p.playbackRate = seg.rate ?? 1;
  p.replace({ uri: seg.src });
  if (seg.start) p.currentTime = seg.start;
}

/**
 * Plays an Echo 2.0 live stream seamlessly with two stacked `expo-video` players: one plays while
 * the other preloads the next clip, then they swap with a short crossfade. The avatar's idle loop
 * plays between sentences; `stream.interrupt()` fades straight back to it.
 */
export function EchoPlayer({
  stream,
  crossfadeMs = 150,
  captions = false,
  contentFit = 'contain',
  background = 'transparent',
  style,
  onError,
  onStateChange,
  testID = 'talksign-echo-player',
}: EchoPlayerProps): React.ReactElement {
  const setup = (p: VideoPlayer) => {
    p.muted = true;
    p.timeUpdateEventInterval = TIME_INTERVAL_S;
  };
  const a = useVideoPlayer(null, setup);
  const b = useVideoPlayer(null, setup);
  const players = React.useMemo(() => [a, b] as const, [a, b]);

  const onErrorRef = React.useRef(onError);
  onErrorRef.current = onError;
  const onStateRef = React.useRef(onStateChange);
  onStateRef.current = onStateChange;

  const driver = React.useMemo<VideoDriver>(
    () => ({
      load: (slot, seg) => loadInto(players[slot], seg),
      play: (slot) => players[slot].play(),
      pause: (slot) => players[slot].pause(),
    }),
    [players],
  );

  const controller = React.useMemo(
    () => new PlaybackController(driver, { crossfadeMs, captions, onError: (e) => onErrorRef.current?.(e) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [crossfadeMs, captions],
  );
  React.useEffect(() => controller.setDriver(driver), [controller, driver]);
  React.useEffect(() => () => controller.destroy(), [controller]);

  const [view, setView] = React.useState<PlayerView>(controller.view);
  const fades = React.useRef([new Animated.Value(0), new Animated.Value(0)]).current;
  const lastState = React.useRef<'idle' | 'signing'>('idle');

  React.useEffect(
    () =>
      controller.subscribe((v) => {
        setView(v);
        v.opacity.forEach((o, i) => {
          Animated.timing(fades[i]!, { toValue: o, duration: controller.crossfadeMs, useNativeDriver: true }).start();
        });
        if (v.state !== lastState.current) {
          lastState.current = v.state;
          onStateRef.current?.(v.state);
        }
      }),
    [controller, fades],
  );

  // Native events -> controller.
  React.useEffect(() => {
    const subs = players.flatMap((p, i) => {
      const slot = i as SlotIndex;
      return [
        p.addListener('playToEnd', () => controller.onEnd(slot)),
        p.addListener('timeUpdate', (e: { currentTime: number }) => controller.onTime(slot, e.currentTime)),
        p.addListener('statusChange', (e: { status: string; error?: { message: string } }) => {
          if (e.status === 'error') controller.onFail(slot, new Error(e.error?.message ?? 'video error'));
        }),
      ];
    });
    return () => subs.forEach((s) => s.remove());
  }, [players, controller]);

  React.useEffect(() => {
    if (!stream) return;
    return controller.attach(stream);
  }, [stream, controller]);

  return (
    <View style={[styles.root, { backgroundColor: background }, style]} testID={testID}>
      {players.map((p, i) => (
        <Animated.View
          key={i}
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { opacity: fades[i], zIndex: view.front === i ? 2 : 1 }]}
          testID={`${testID}-slot-${i}`}
        >
          <VideoView player={p} style={StyleSheet.absoluteFill} contentFit={contentFit} nativeControls={false} />
        </Animated.View>
      ))}
      {captions && view.caption ? (
        <Text style={styles.caption} accessibilityLiveRegion="polite" testID={`${testID}-caption`}>
          {view.caption}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { position: 'relative', overflow: 'hidden', width: '100%', aspectRatio: 9 / 16 },
  caption: {
    position: 'absolute', left: 0, right: 0, bottom: '6%', zIndex: 3, textAlign: 'center', color: '#fff',
    fontSize: 18, fontWeight: '600', textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 3,
    textShadowOffset: { width: 0, height: 1 },
  },
});
