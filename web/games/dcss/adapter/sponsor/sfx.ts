// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Short sound effects made in code with ZzFX (MIT, Frank Force; npm "zzfx"
 * 1.4.0, see SOURCES.md): no sound files to download. Off when the player
 * turns sounds off in the sponsor office; browsers only start audio after a
 * tap or key press, which every sound here follows.
 */
import { zzfx } from 'zzfx';

const SOUNDS: Record<string, (number | undefined)[]> = {
  // [volume, randomness, frequency, attack, sustain, release, shape, shapeCurve,
  //  slide, deltaSlide, pitchJump, pitchJumpTime, repeatTime, noise, modulation,
  //  bitCrush, delay, sustainVolume, decay, tremolo]
  steam: [0.5, 0.05, 220, 0.02, 0.35, 0.4, 4, 0, 0, 0, 0, 0, 0, 1.2, 0, 0, 0, 0.6, 0.1],
  arc: [0.6, 0.05, 600, 0, 0.05, 0.25, 3, 2, -8, 0, 0, 0, 0.06, 0.6, 0, 0.4],
  alarm: [0.45, 0, 880, 0, 0.12, 0.08, 1, 1, 0, 0, -220, 0.08, 0.16, 0, 0, 0, 0, 0.8],
  drop: [0.7, 0.05, 90, 0, 0.06, 0.4, 4, 1.5, -2, 0, 0, 0, 0, 0.8, 0, 0.1],
  lift: [0.5, 0, 140, 0.05, 0.4, 0.3, 2, 1, 2, 0, 0, 0, 0, 0.2, 2],
  vent: [0.5, 0.05, 160, 0.05, 0.8, 0.6, 4, 0, -1, 0, 0, 0, 0, 0.9, 0, 0, 0, 0.5],
  attune: [0.5, 0, 330, 0.1, 0.4, 0.5, 0, 1, 0, 0, 330, 0.1, 0, 0, 4, 0, 0, 0.6],
  drain: [0.45, 0.05, 120, 0.05, 0.6, 0.5, 4, 0, -0.5, 0, 0, 0, 0, 0.7],
  shake: [0.6, 0.1, 60, 0, 0.15, 0.4, 4, 1, -1, 0, 0, 0, 0, 1],
  feed: [0.3, 0, 660, 0, 0.04, 0.12, 0, 1, 0, 0, 220, 0.05],
  stamp: [0.5, 0, 120, 0, 0.02, 0.15, 4, 1, -4, 0, 0, 0, 0, 0.5],
  choose: [0.25, 0, 520, 0, 0.02, 0.06, 0, 1],
  hazard: [0.35, 0, 1200, 0, 0.18, 0.05, 1, 0, 0, 0, -300, 0.06, 0.1],
  achievement: [0.45, 0, 520, 0.02, 0.25, 0.3, 0, 1, 0, 0, 260, 0.08, 0.08],
};

const KEY = 'dce.sfx';

export function soundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSoundOn(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // ignore
  }
}

export function play(name: string): void {
  const params = SOUNDS[name];
  if (!params || !soundOn()) return;
  try {
    zzfx(...params);
  } catch {
    // No audio device, or the browser blocked it: silence is fine.
  }
}
