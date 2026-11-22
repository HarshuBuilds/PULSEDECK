/**
 * Minimal typings for `web-audio-engine`, the pure-JS Web Audio backend used by
 * the headless renderer and the export proof. The app itself uses the browser's
 * native OfflineAudioContext; this package supplies the same interface in node.
 */
declare module 'web-audio-engine' {
  export const OfflineAudioContext: new (
    numberOfChannels: number,
    length: number,
    sampleRate: number,
  ) => BaseAudioContext;
}
