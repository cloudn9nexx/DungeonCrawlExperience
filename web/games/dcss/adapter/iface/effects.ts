// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Combat and environment feedback over the dungeon, driven only by engine
 * events (dce-ui.cc: creature health changes and deaths, terrain changes in
 * view) and the player's own health changes. Projectiles and spell bolts are
 * the game's own animations, drawn by the client; nothing here is invented.
 * Motion follows the player's setting and the system's reduced-motion
 * preference: "reduced" keeps static numbers, "off" shows nothing.
 */
import { h } from './dom.ts';
import type { EngineEvent } from '../ui-data.ts';

export type Motion = 'full' | 'reduced' | 'off';

export interface CellBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MAX_NODES = 48;

export class Effects {
  readonly element: HTMLDivElement;
  #motion: Motion = 'full';
  #warnLayer: HTMLDivElement | null = null;

  constructor() {
    this.element = h('div', { class: 'wt-fx', 'aria-hidden': 'true' });
  }

  set motion(motion: Motion) {
    this.#motion = motion;
  }

  place(rect: { left: number; top: number; width: number; height: number }): void {
    Object.assign(this.element.style, {
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
  }

  #reduced(): boolean {
    return (
      this.#motion !== 'full' ||
      (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
    );
  }

  #add(node: HTMLElement, life = 1300): void {
    while (this.element.childElementCount >= MAX_NODES) this.element.firstElementChild?.remove();
    if (this.#reduced()) node.style.animation = 'none';
    this.element.append(node);
    setTimeout(() => node.remove(), this.#reduced() ? Math.min(life, 900) : life);
  }

  /** An engine event at a cell; `player` is the player's cell box, for directions. */
  event(event: EngineEvent, box: CellBox | null, player: CellBox | null): void {
    if (this.#motion === 'off' || !box) return;
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const at = (node: HTMLElement) => {
      node.style.left = `${cx}px`;
      node.style.top = `${cy}px`;
      return node;
    };
    const full = !this.#reduced();
    switch (event.t) {
      case 'dmg':
      case 'heal': {
        const heal = event.t === 'heal';
        if (!heal && full) {
          const angle = player ? (Math.atan2(cy - (player.y + player.h / 2), cx - (player.x + player.w / 2)) * 180) / Math.PI : -35;
          const slash = at(h('div', { class: 'wt-fx__hit' }));
          slash.style.setProperty('--a', `${angle}deg`);
          slash.style.setProperty('--s', `${Math.round(box.w * 1.1)}px`);
          this.#add(slash, 400);
        }
        const num = at(
          h('div', {
            class: 'wt-fx__num',
            'data-kind': heal ? 'heal' : event.hostile ? 'foe' : 'ally',
            text: `${heal ? '+' : ''}${event.n}`,
          }),
        );
        num.style.top = `${box.y + box.h * 0.2}px`;
        this.#add(num, 1200);
        break;
      }
      case 'die': {
        if (full) {
          const burst = at(h('div', { class: 'wt-fx__burst' }));
          burst.style.setProperty('--s', `${Math.round(box.w * 1.4)}px`);
          this.#add(burst, 700);
        }
        const ring = at(h('div', { class: 'wt-fx__ring' }));
        ring.style.setProperty('--s', `${Math.round(box.w)}px`);
        ring.style.setProperty('--c', '#D74747');
        this.#add(ring, 1000);
        break;
      }
      case 'feat': {
        if (event.k === 'door') return;
        const colour = event.k === 'trap' ? '#F5B942' : event.k === 'breach' ? '#D9DEE5' : '#42D9CF';
        const ring = at(h('div', { class: 'wt-fx__ring' }));
        ring.style.setProperty('--s', `${Math.round(box.w * 1.2)}px`);
        ring.style.setProperty('--c', colour);
        this.#add(ring, 1000);
        if (event.k === 'trap' || event.k === 'breach') {
          const label = at(h('div', { class: 'wt-fx__label', text: event.k === 'trap' ? 'Trap' : 'Breach' }));
          label.style.setProperty('--c', colour);
          this.#add(label, 1700);
        }
        break;
      }
      case 'boss': {
        const ring = at(h('div', { class: 'wt-fx__ring' }));
        ring.style.setProperty('--s', `${Math.round(box.w * 1.6)}px`);
        ring.style.setProperty('--c', '#D74747');
        this.#add(ring, 1000);
        break;
      }
      default:
        break;
    }
  }

  /**
   * Cells a creature is winding up to strike, marked until the strike lands
   * or is abandoned. Not motion: shown at every motion setting.
   */
  warn(boxes: (CellBox | null)[]): void {
    let layer = this.#warnLayer;
    if (!layer) {
      layer = h('div', { class: 'wt-fx__warns' });
      this.#warnLayer = layer;
      this.element.append(layer);
    }
    const shown = boxes.filter((box): box is CellBox => box !== null);
    layer.replaceChildren(
      ...shown.map((box) => {
        const mark = h('div', { class: 'wt-fx__warn', title: 'Incoming: step out of the marked square' });
        Object.assign(mark.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
        return mark;
      }),
    );
  }

  /** The player lost health: a number at their cell and a red edge toward the likely source. */
  playerHurt(amount: number, box: CellBox | null, from: { dx: number; dy: number } | null): void {
    if (this.#motion === 'off') return;
    if (box) {
      const num = h('div', { class: 'wt-fx__num', 'data-kind': 'you', text: `-${amount}` });
      num.style.left = `${box.x + box.w / 2}px`;
      num.style.top = `${box.y + box.h * 0.1}px`;
      this.#add(num, 1200);
    }
    if (!this.#reduced()) {
      const vignette = h('div', { class: 'wt-fx__vignette' });
      if (from) {
        vignette.style.setProperty('--vx', `${50 - from.dx * 40}%`);
        vignette.style.setProperty('--vy', `${50 - from.dy * 40}%`);
      }
      this.#add(vignette, 700);
    }
  }
}
