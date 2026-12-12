// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * The System's voice in the interface: original lines (dark humour, corporate
 * absurdity) for its broadcast overlays and banners. The game's own messages
 * stay the game's; these only frame them.
 */

const pick = (lines: readonly string[], seed: string): string => {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return lines[Math.abs(hash) % lines.length]!;
};

const ACHIEVEMENT = [
  'Logged, timestamped and quietly monetised.',
  'Somewhere, a focus group nodded.',
  'This accomplishment is non-transferable, non-refundable and non-negotiable.',
  'Ratings ticked up by a statistically insignificant amount. Well done.',
  'Legal asks that you stop doing things they have to write down.',
  'Our sponsors would like you to know they were always believers.',
  'A participation ribbon has been printed and immediately shredded.',
] as const;

const BOSS = [
  'Insurance has declined to comment on this matchup.',
  'Please keep all limbs inside the arena. Or don’t. We film either way.',
  'Viewers are advised that the crawler is not expected to win.',
  'This segment is brought to you by a company that makes bandages.',
  'Betting lines are open. Not for you, crawler.',
  'Management reminds the local talent to make it last.',
] as const;

const BOX = [
  'Contents may have shifted during your near-death experience.',
  'Batteries not included. Neither is mercy.',
  'Packed by an intern who resents you personally.',
  'Your satisfaction is noted and will be used against you.',
  'Warranty void where survival is not guaranteed.',
] as const;

const BOX_RICH = [
  'Accounting is going to have questions about this one.',
  'Someone in procurement just got fired. Enjoy.',
  'The audience gasped. We have it on tape. We will replay it at your funeral.',
] as const;

const LEVEL = [
  'Try not to waste it.',
  'Your body has been updated. Terms of service unchanged.',
  'Growth detected. Adjusting difficulty to compensate.',
  'The System approves of measurable progress.',
] as const;

const DISTRICT = [
  'New territory. New ways to die. Lovely.',
  'Map data updated. Mortality forecast unchanged.',
  'Local residents have been informed of your arrival. They are thrilled.',
] as const;

export const quip = {
  achievement: (seed: string) => pick(ACHIEVEMENT, seed),
  boss: (seed: string) => pick(BOSS, seed),
  box: (seed: string, grade: number) => pick(grade >= 2 ? BOX_RICH : BOX, seed),
  level: (seed: string) => pick(LEVEL, seed),
  district: (seed: string) => pick(DISTRICT, seed),
};

/** Lines for the broadcast's ticker strip. */
export const TICKER =
  'SYSTEM FEED · ALL CRAWLERS ARE VOLUNTEERS FOR LEGAL PURPOSES · SAFE ROOMS ARE SAFE UNTIL THEY ARE NOT · REWARD BOXES OPEN ONLY IN SAFE ROOMS · KEEP WATCHING ·';

/** Reward box grades (dsystem.h box_grade), with their interface colour. */
export const GRADES = [
  { name: 'Bronze', color: '#C9874A' },
  { name: 'Silver', color: '#C5CCD6' },
  { name: 'Gold', color: '#F5B942' },
  { name: 'Platinum', color: '#9FE7E1' },
  { name: 'Legendary', color: '#C08CFF' },
  { name: 'Celestial', color: '#FFFFFF' },
] as const;
