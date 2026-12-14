/**
 * PulseDeck v3.14 — Mix Doctor listen switch (item 3).
 *
 * The A/B switch must change the live strip graph without ever writing to
 * the saved project. Cases:
 *
 *   • setStripPreview stores the spec and applies it at once (the drive
 *     curve is rebuilt now; EQ gains ramp, so they settle over time — the
 *     offline context never advances, so these checks read the stored
 *     preview plus the instantly-applied curve);
 *   • applyMix keeps the preview instead of the saved spec;
 *   • null restores the saved strip;
 *   • the saved channel object is never mutated by a preview.
 */

import { OfflineAudioContext as EngineOfflineAudioContext } from 'web-audio-engine';
import { ChannelRack } from '../src/audio/channelRack';
import { SmplrLoader } from '../src/audio/smplrLoader';
import { composeSong } from '../src/music/composer';
import { dynamicChannels, NEUTRAL_CHANNEL_STRIP, type ChannelStrip } from '../src/types/universal';
import { equal, ok, run, test } from './harness';

(globalThis as unknown as { OfflineAudioContext: unknown }).OfflineAudioContext =
  EngineOfflineAudioContext;

const savedStrip: ChannelStrip = {
  lowDb: 6,
  midDb: -7,
  highDb: 5,
  hpfHz: 90,
  lpfHz: 9000,
  delaySend: 0.25,
  drive: 0.55,
};

function fixture() {
  const base = composeSong({ style: 'rock', bars: 2, seed: 44 }).project;
  const channel = dynamicChannels(base)[0]!;
  return { ...channel, strip: { ...savedStrip } };
}

function rackFor(channel: ReturnType<typeof fixture>) {
  const ctx = new EngineOfflineAudioContext(2, 128, 44_100);
  return {
    rack: new ChannelRack(
      ctx,
      { dry: ctx.createGain(), sidechain: ctx.createGain(), reverb: ctx.createGain() },
      [channel],
      new SmplrLoader({ offline: true }),
      null,
    ),
    channel,
  };
}

test('[V3.14] a raw preview flattens the live strip and never writes the saved channel', () => {
  const { rack, channel } = rackFor(fixture());
  const raw: ChannelStrip = { ...NEUTRAL_CHANNEL_STRIP, drive: 0, delaySend: channel.strip!.delaySend };

  rack.setStripPreview(channel.id, raw);
  const strip = rack.getStrip(channel.id);
  ok(strip !== null, 'the channel has a strip graph');
  equal(rack.getStripPreview(channel.id), raw, 'the preview is the raw spec');
  equal(strip!.curveDrive, 0, 'the drive curve follows the preview at once');
  equal(channel.strip, savedStrip, 'the saved strip is unchanged');
});

test('[V3.14] applyMix keeps the preview, and null restores the saved strip', () => {
  const { rack, channel } = rackFor(fixture());
  const fixed: ChannelStrip = { ...savedStrip, lowDb: -3, hpfHz: 95, drive: 0 };

  rack.setStripPreview(channel.id, fixed);
  rack.applyMix([channel]);
  equal(rack.getStripPreview(channel.id), fixed, 'the fixed preview survives a mix apply');
  equal(rack.getStrip(channel.id)?.curveDrive, 0, 'the preview drive is still live after applyMix');

  rack.setStripPreview(channel.id, null);
  equal(rack.getStripPreview(channel.id), null, 'null clears the preview');
  equal(rack.getStrip(channel.id)?.curveDrive, savedStrip.drive, 'the saved drive curve is restored');
  equal(channel.strip, savedStrip, 'the saved strip is still untouched');
});

void run();
