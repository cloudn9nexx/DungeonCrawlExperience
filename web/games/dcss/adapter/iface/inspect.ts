// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Inspecting what is on a map cell the player tapped or clicked: a creature
 * (its sprite, name, level, health, disposition, observed behaviour, the
 * game's description) or the items and feature there, with what can be done
 * about it. Everything comes from the engine's monster_info for that cell
 * (dce-ui.cc dce_ui_send_cell_desc), the player's knowledge: what the
 * crawler has not learnt stays unknown. Nothing is done until a button is
 * pressed, and selecting takes no game time.
 */
import { append, capitalise, h, icon } from './dom.ts';
import { Texture, stripArticle, type CellDescription, type MonsterDescription } from '../ui-data.ts';

export type Disposition = 'hostile' | 'wary' | 'neutral' | 'friendly' | 'allied' | 'surrendered';

const STANCES: Disposition[] = ['hostile', 'wary', 'neutral', 'friendly', 'allied', 'surrendered'];

/** mon_attitude_type and the crawler's own knowledge → the five dispositions. */
export function disposition(
  mon: Pick<MonsterDescription, 'att' | 'attrs' | 'candidate' | 'companion'> & { stance?: number },
): Disposition {
  // Survivors: the engine's social stance is authoritative.
  const stance = mon.stance !== undefined ? STANCES[mon.stance] : undefined;
  if (stance) return stance;
  if (mon.att === 4 || mon.att === 5 || mon.companion) return 'allied';
  if (mon.att === 3) return 'friendly';
  // Beaten into submission, or a calm animal that could be won over.
  if (mon.candidate) return 'wary';
  if (mon.att === 0) return 'hostile';
  return 'neutral';
}

export const DISPOSITION_LABEL: Record<Disposition, string> = {
  hostile: 'Hostile',
  wary: 'Wary',
  neutral: 'Neutral',
  friendly: 'Friendly',
  allied: 'Allied',
  surrendered: 'Surrendered',
};

const THREAT = ['Trivial', 'Easy', 'Tough', 'Nasty'];
const THREAT_COLOUR = ['#8D97A5', '#D9DEE5', '#F5B942', '#D74747'];
const HEALTH_COLOUR = ['#5DBB6A', '#5DBB6A', '#B6D35A', '#F5B942', '#E08A3C', '#D74747'];

export interface InspectActions {
  /** Upstream's click on the cell: attack in reach, travel otherwise. */
  click(x: number, y: number): void;
  /** Fire the quivered action at the cell. */
  fireAt(x: number, y: number): void;
  /** Offer a bonding treat (null when none is carried). */
  treat: (() => void) | null;
  /** Order allies (the game's own command). */
  command(): void;
  /** Open the game's conversation with the creature at a cell. */
  talk(x: number, y: number): void;
  canFire: boolean;
  close(): void;
}

export function dispositionChip(d: Disposition): HTMLElement {
  return h('span', { class: 'wt-disp', 'data-d': d, 'data-testid': 'wt-disposition' }, [
    h('i'),
    DISPOSITION_LABEL[d],
  ]);
}

/** The inspection card for a cell; `desc` null while the engine is asked. */
export function inspectCard(
  pos: { x: number; y: number },
  sprite: string,
  desc: CellDescription | null,
  actions: InspectActions,
  tile: (tiles: readonly number[], tex: number) => string,
): HTMLElement {
  const close = h(
    'button',
    { type: 'button', class: 'wt-icon-btn', 'aria-label': 'Close', onClick: actions.close },
    [icon('close', 18)],
  );
  const card = h('div', { class: 'wt-creature', role: 'dialog', 'aria-label': 'Inspection', 'data-testid': 'wt-inspect' });
  if (!desc) {
    card.append(
      h('div', { class: 'wt-inspect__head' }, [
        sprite ? h('img', { src: sprite, alt: '' }) : null,
        h('div', { class: 'wt-note', style: 'flex:1', text: 'Scanning…' }),
        close,
      ]),
    );
    return card;
  }
  if (desc.unknown) {
    card.append(
      h('div', { class: 'wt-inspect__head' }, [
        h('div', { class: 'wt-note', style: 'flex:1', text: 'You know nothing about this place yet.' }),
        close,
      ]),
    );
    return card;
  }
  const buttons = h('div', { class: 'wt-actions-row' });
  const add = (label: string, run: () => void, extra: Record<string, unknown> = {}) =>
    buttons.append(
      h('button', {
        type: 'button',
        class: 'wt-btn',
        text: label,
        onClick: () => {
          actions.close();
          run();
        },
        ...extra,
      }),
    );
  const mon = desc.mon;
  const dist = desc.dist ?? 99;
  if (mon) {
    const d = disposition(mon);
    card.dataset.d = d;
    const threat = mon.threat >= 0 && mon.threat < THREAT.length ? THREAT[mon.threat] : null;
    const on = Math.max(0, 6 - Math.max(0, Math.min(6, mon.dam)));
    append(
      card,
      [
      h('div', { class: 'wt-inspect__head' }, [
        sprite ? h('img', { src: sprite, alt: '' }) : h('span', { class: 'wt-box-glyph' }, [icon('skull', 28)]),
        h('div', { style: 'flex:1;min-width:0' }, [
          h('div', { class: 'wt-inspect__name', text: capitalise(stripArticle(mon.name)), 'data-testid': 'wt-inspect-name' }),
          h('div', { class: 'wt-row__meta', style: 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:3px' }, [
            dispositionChip(d),
            h('span', { class: 'wt-tag', style: 'color:var(--text)', text: `Level ${mon.hd}` }),
            threat
              ? h('span', { class: 'wt-tag', style: `color:${THREAT_COLOUR[mon.threat]}`, text: `${threat} threat` })
              : null,
            mon.boss ? h('span', { class: 'wt-tag', style: 'color:var(--gold)', text: mon.boss }) : null,
          ]),
        ]),
        close,
      ]),
      h('div', { class: 'wt-healthbar', style: `--hc:${HEALTH_COLOUR[Math.min(5, mon.dam)]}`, title: mon.health }, [
        ...Array.from({ length: 6 }, (_, i) => h('i', { 'data-on': String(i < on) })),
      ]),
      h('dl', { class: 'wt-kv' }, [
        h('dt', { text: 'Health' }),
        h('dd', { text: capitalise(mon.health) + (mon.maxhp ? ` · max HP ${mon.maxhp}` : '') }),
        h('dt', { text: 'Speed' }),
        h('dd', { text: capitalise((mon.speed || 'normal').replace(/^speed:\s*/i, '')) }),
        h('dt', { text: 'Distance' }),
        h('dd', { text: dist <= 1 ? 'Next to you' : `${dist} squares` }),
      ]),
      mon.attrs.length || mon.companion || mon.candidate
        ? h('div', { class: 'wt-attrs-list', 'data-testid': 'wt-behaviours' }, [
            ...mon.attrs.map((attr) => h('span', { text: capitalise(attr) })),
            mon.companion ? h('span', { style: 'color:var(--green)', text: 'Your companion' }) : null,
            mon.candidate ? h('span', { style: 'color:var(--green)', text: 'Could be won over with treats' }) : null,
          ])
        : null,
      ],
    );
    if (mon.known?.length) {
      card.append(
        h(
          'dl',
          { class: 'wt-kv', 'data-testid': 'wt-known' },
          mon.known.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: capitalise(v) })]),
        ),
      );
    }
    if (mon.talkopts?.length) {
      // What could be said, before anything is committed: skill, likelihood, cost.
      card.append(
        h('details', { class: 'wt-details', 'data-testid': 'wt-talkopts' }, [
          h('summary', { text: 'What you could say' }),
          h(
            'ul',
            { class: 'wt-list' },
            mon.talkopts.map(([label, detail]) =>
              h('li', { class: 'wt-row', style: 'min-height:40px;cursor:default;display:block' }, [
                h('div', { class: 'wt-row__name', text: label }),
                h('div', { class: 'wt-row__meta', text: detail }),
              ]),
            ),
          ),
        ]),
      );
    }
    if (mon.desc.trim()) {
      card.append(
        h('details', { class: 'wt-details' }, [h('summary', { text: 'What the System knows' }), h('div', { class: 'wt-desc', text: mon.desc.trim() })]),
      );
    }
    if (mon.talk) add('Talk', () => actions.talk(pos.x, pos.y), d === 'hostile' ? {} : { 'data-primary': 'true' });
    if (d === 'hostile') {
      if (dist <= 1) add('Attack', () => actions.click(pos.x, pos.y), { 'data-danger': 'true', 'data-primary': 'true' });
      else {
        if (actions.canFire) add('Fire at', () => actions.fireAt(pos.x, pos.y), { 'data-primary': 'true' });
        add('Engage', () => actions.click(pos.x, pos.y), { 'data-danger': 'true' });
      }
    } else {
      if ((mon.candidate || mon.companion) && actions.treat && dist <= 1)
        add(mon.companion ? 'Feed a treat' : 'Offer a treat', actions.treat, { 'data-primary': 'true' });
      if (dist > 1) add('Walk over', () => actions.click(pos.x, pos.y));
      if (d === 'allied') add('Command allies', actions.command);
    }
  } else {
    const items = desc.items ?? [];
    card.append(
      h('div', { class: 'wt-inspect__head' }, [
        items[0]?.tile.length ? h('img', { src: tile(items[0].tile, Texture.MAIN), alt: '' }) : null,
        h('div', { style: 'flex:1;min-width:0' }, [
          h('div', { class: 'wt-inspect__name', text: capitalise(stripArticle(items[0]?.name ?? desc.feat ?? 'Here')) }),
          h('div', { class: 'wt-row__meta', text: `${capitalise(desc.feat ?? '')}${dist < 99 ? ` · ${dist} square${dist === 1 ? '' : 's'} away` : ''}` }),
        ]),
        close,
      ]),
    );
    if (items.length > 1) {
      card.append(
        h(
          'ul',
          { class: 'wt-list' },
          items.slice(1, 8).map((item) =>
            h('li', { class: 'wt-row', style: 'min-height:40px;cursor:default' }, [
              item.tile.length ? h('img', { src: tile(item.tile, Texture.MAIN), alt: '' }) : null,
              h('span', { class: 'wt-row__name', text: capitalise(stripArticle(item.name)) }),
            ]),
          ),
        ),
      );
    }
    if (!desc.visible) card.append(h('p', { class: 'wt-note', text: 'Remembered, not in view now.' }));
    if (dist > 0) add('Go there', () => actions.click(pos.x, pos.y), { 'data-primary': 'true' });
  }
  if (buttons.childElementCount) card.append(buttons);
  return card;
}
