// SPDX-License-Identifier: GPL-2.0-or-later
/** Small DOM helpers for the crawler interface (no framework: it lives beside the game frame). */

export type Child = Node | string | number | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  children: Child[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = String(value);
    else if (key === 'onClick') node.addEventListener('click', value as EventListener);
    else if (key === 'style') node.setAttribute('style', String(value));
    else if (key === 'text') node.textContent = String(value);
    else if (key in node && typeof value !== 'string')
      (node as unknown as Record<string, unknown>)[key] = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  append(node, children);
  return node;
}

export function append(node: Element, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'number' ? String(child) : child);
  }
}

const SVG = 'http://www.w3.org/2000/svg';

export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number | undefined> = {},
  children: (SVGElement | string)[] = [],
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== undefined) node.setAttribute(key, String(value));
  }
  for (const child of children) node.append(child);
  return node;
}

/** Line icons (24x24, stroke). Angular on purpose: the System's interface. */
const ICONS: Record<string, string> = {
  bag: '<path d="M5 8h14l-1.5 12h-11z"/><path d="M9 8V5h6v3"/><path d="M9 12h6"/>',
  hero: '<path d="M12 3l5 3v5l-5 3-5-3V6z"/><path d="M5 21l2-5h10l2 5"/>',
  powers: '<path d="M13 2L5 13h6l-1 9 8-11h-6z"/>',
  skills: '<path d="M4 20l7-7"/><path d="M14 4l6 6-7 7-6-6z"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',
  more: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  feats: '<path d="M7 4h10v4a5 5 0 0 1-10 0z"/><path d="M12 13v4M8 21h8M9 17h6"/>',
  comms: '<path d="M4 5h16v10H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  ground: '<path d="M3 19h18"/><path d="M7 15h10l-1-6H8z"/><path d="M10 9V6h4v3"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  log: '<path d="M4 6h16M4 12h11M4 18h14"/>',
  keyboard: '<rect x="3" y="7" width="18" height="11"/><path d="M7 11h1M11 11h1M15 11h1M7 15h10"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  menu: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
  leave: '<path d="M14 4h6v16h-6"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
  pin: '<path d="M9 3h6l-1 6 3 3H7l3-3z"/><path d="M12 12v9"/>',
  target: '<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  shield: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/>',
  skull: '<path d="M6 10a6 6 0 0 1 12 0v4l-2 1v3H8v-3l-2-1z"/><path d="M9.5 11h.01M14.5 11h.01"/>',
  box: '<path d="M3 8l9-4 9 4v9l-9 4-9-4z"/><path d="M3 8l9 4 9-4M12 12v9"/>',
};

export function icon(name: string, size = 20): SVGElement {
  const wrap = document.createElement('div');
  wrap.innerHTML = `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter">${ICONS[name] ?? ''}</svg>`;
  return wrap.firstElementChild as SVGElement;
}

/** Long press (or right click) on an element: `onLong`; otherwise a click is `onTap`. */
export function pressable(element: HTMLElement, onTap: () => void, onLong: () => void): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let long = false;
  let start: { x: number; y: number } | null = null;
  element.addEventListener('pointerdown', (event) => {
    long = false;
    start = { x: event.clientX, y: event.clientY };
    clearTimeout(timer);
    timer = setTimeout(() => {
      long = true;
      onLong();
    }, 480);
  });
  const cancel = () => clearTimeout(timer);
  element.addEventListener('pointermove', (event) => {
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) cancel();
  });
  element.addEventListener('pointerup', cancel);
  element.addEventListener('pointercancel', cancel);
  element.addEventListener('pointerleave', cancel);
  element.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    if (!long) {
      long = true;
      onLong();
    }
  });
  element.addEventListener('click', () => {
    if (long) {
      long = false;
      return;
    }
    onTap();
  });
}

export const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Plain text without DCSS colour tags ("<red>…</red>"; "<<" is a literal "<"). */
export function stripTags(text: string): string {
  return text.replace(/<<|<\/?[a-z:]+>/gi, (match) => (match === '<<' ? '<' : ''));
}
