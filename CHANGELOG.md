# Changelog

## 0.1.0 (2026-11-29)

- First release.
- `<EchoPlayer stream />`: plays an Echo 2.0 live stream on iOS and Android with two stacked
  `expo-video` players (preload next, 150 ms crossfade, idle loop, captions, interrupt).
- `useEchoStream(client, options)`: opens/closes an `EchoStream` with the component.
- `tokenFetch({ getToken })`: short-lived `tst_…` tokens from your server, refreshed before expiry
  and once on 401. `assertNotSecretKey()` guards against shipping an `sk-` key.
- `PlaybackController`: the platform-independent playback logic, for custom players.
