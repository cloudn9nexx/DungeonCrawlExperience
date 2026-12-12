// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * The district map: the current floor's network as the crawler knows it
 * (dce-ui.cc _write_world). Districts sit on the floor's 3x3 regional grid;
 * their maps are nodes, joined by the passages the crawler has seen or used.
 * Maps known only by an entrance are drawn as unexplored outlines; anything
 * else stays off the map. This is navigation between districts, not the
 * tactical level map (the game's own minimap and level map, X).
 */
import { h, svg } from './dom.ts';
import { LinkKind, type WorldInfo, type WorldMap } from '../ui-data.ts';

const W = 300;
const H = 246;
const CW = W / 3;
const CH = H / 3;

/** Node offsets inside a district's region, by how many maps it shows. */
const OFFSETS: Record<number, [number, number][]> = {
  1: [[0, 0.08]],
  2: [
    [-0.24, 0.08],
    [0.24, 0.08],
  ],
  3: [
    [-0.26, -0.02],
    [0.26, -0.02],
    [0, 0.28],
  ],
  4: [
    [-0.26, -0.02],
    [0.26, -0.02],
    [-0.26, 0.3],
    [0.26, 0.3],
  ],
};

const LINK_STYLE: Record<number, { stroke: string; dash?: string; width: number; label: string }> = {
  [LinkKind.TUNNEL]: { stroke: '#8D97A5', width: 2, label: 'Tunnel' },
  [LinkKind.ROAD]: { stroke: '#C9B48A', width: 3, label: 'Road' },
  [LinkKind.WATERWAY]: { stroke: '#4F7FE8', dash: '6 3', width: 2.5, label: 'Waterway' },
  [LinkKind.CRAWLWAY]: { stroke: '#8D97A5', dash: '2 3', width: 2, label: 'Crawlway' },
  [LinkKind.STREET]: { stroke: '#D9DEE5', width: 1.5, label: 'Street' },
};

export function linkKindName(kind: number): string {
  return kind === LinkKind.DESCENT ? 'Way down' : (LINK_STYLE[kind]?.label ?? 'Passage');
}

/** A district's name as it fits its region's label. */
function shortName(name: string): string {
  const text = name.replace(/^the\s+/i, '').toUpperCase();
  return text.length > 19 ? `${text.slice(0, 18)}…` : text;
}

interface Placed {
  map: WorldMap;
  x: number;
  y: number;
}

export function districtMap(world: WorldInfo, onSelect?: (map: WorldMap) => void): HTMLElement {
  const wrap = h('div', { class: 'wt-dmap', 'data-testid': 'district-map' });
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'District map' });
  wrap.append(root);
  if (!world.maps.length) {
    wrap.append(
      h('div', {
        class: 'wt-empty',
        style: 'position:absolute;inset:0;display:grid;place-items:center;padding:12px;text-align:center',
        text: 'No district data here.',
      }),
    );
    return wrap;
  }

  // Districts and their cells; a district without a known cell takes a free one.
  const districts = new Map<string, WorldMap[]>();
  for (const map of world.maps) {
    const list = districts.get(map.k) ?? [];
    list.push(map);
    districts.set(map.k, list);
  }
  const used = new Set<string>();
  const cellOf = new Map<string, [number, number]>();
  for (const [key, maps] of districts) {
    const first = maps[0]!;
    if (first.cx >= 0 && first.cy >= 0) {
      cellOf.set(key, [first.cx, first.cy]);
      used.add(`${first.cx},${first.cy}`);
    }
  }
  for (const key of districts.keys()) {
    if (cellOf.has(key)) continue;
    for (let i = 0; i < 9; i++) {
      const cell: [number, number] = [i % 3, Math.floor(i / 3)];
      if (!used.has(cell.join(','))) {
        cellOf.set(key, cell);
        used.add(cell.join(','));
        break;
      }
    }
  }

  const placed = new Map<number, Placed>();
  const regions = svg('g');
  const lines = svg('g');
  const nodes = svg('g');
  root.append(regions, lines, nodes);

  for (const [key, maps] of districts) {
    const [cx, cy] = cellOf.get(key) ?? [1, 1];
    const x0 = cx * CW;
    const y0 = cy * CH;
    const visited = maps.some((map) => map.v);
    const cleared = maps.some((map) => map.clr);
    regions.append(
      svg('rect', {
        x: x0 + 4,
        y: y0 + 4,
        width: CW - 8,
        height: CH - 8,
        fill: visited ? 'rgba(36,43,52,.85)' : 'rgba(36,43,52,.25)',
        stroke: visited ? (cleared ? '#5DBB6A' : '#394552') : '#394552',
        'stroke-dasharray': visited ? undefined : '4 3',
      }),
      svg(
        'text',
        {
          x: x0 + 9,
          y: y0 + 17,
          'font-size': 10,
          fill: visited ? '#D9DEE5' : '#8D97A5',
        },
        [shortName(maps[0]!.d)],
      ),
    );
    if (cleared)
      regions.append(
        svg('text', { x: x0 + CW - 10, y: y0 + 17, 'font-size': 11, fill: '#5DBB6A', 'text-anchor': 'end' }, [
          'CLEARED',
        ]),
      );
    const sorted = [...maps].sort((a, b) => a.i - b.i);
    const offsets = OFFSETS[Math.min(4, sorted.length)] ?? OFFSETS[4]!;
    sorted.forEach((map, index) => {
      const [ox, oy] = offsets[index % offsets.length]!;
      placed.set(map.i, { map, x: x0 + CW / 2 + ox * CW, y: y0 + CH / 2 + oy * CH });
    });
  }

  // Passages.
  for (const link of world.links) {
    const a = placed.get(link.a);
    if (!a) continue;
    if (link.k === LinkKind.DESCENT) {
      nodes.append(
        svg('path', {
          d: `M${a.x + 9} ${a.y + 7} l5 0 l-2.5 5z`,
          fill: '#F5B942',
        }),
        svg('text', { x: a.x + 16, y: a.y + 13, 'font-size': 9, fill: '#F5B942' }, [`F${link.to ?? '?'}`]),
      );
      continue;
    }
    const b = placed.get(link.b);
    if (!b) continue;
    const style = LINK_STYLE[link.k] ?? LINK_STYLE[LinkKind.TUNNEL]!;
    lines.append(
      svg('line', {
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        stroke: style.stroke,
        'stroke-width': style.width,
        'stroke-dasharray': style.dash,
        opacity: a.map.v && b.map.v ? 0.9 : 0.55,
      }),
    );
  }

  // Maps.
  for (const { map, x, y } of placed.values()) {
    const here = map.i === world.here;
    const group = svg('g', { 'data-map': map.i, style: onSelect ? 'cursor:pointer' : undefined });
    if (here) {
      group.append(
        svg('circle', { cx: x, cy: y, r: 13, fill: 'none', stroke: '#42D9CF', 'stroke-width': 1.5 }, [
          svg('animate', { attributeName: 'r', values: '11;15;11', dur: '2s', repeatCount: 'indefinite' }),
        ]),
      );
    }
    const size = map.side ? 6 : 8;
    group.append(
      svg('rect', {
        x: x - size,
        y: y - size,
        width: size * 2,
        height: size * 2,
        transform: `rotate(45 ${x} ${y})`,
        fill: here ? '#42D9CF' : map.v ? '#4B5866' : 'transparent',
        stroke: here ? '#42D9CF' : map.v ? '#8D97A5' : '#8D97A5',
        'stroke-dasharray': map.v ? undefined : '3 2',
      }),
    );
    if (!map.v)
      group.append(svg('text', { x, y: y + 4, 'font-size': 10, fill: '#8D97A5', 'text-anchor': 'middle' }, ['?']));
    if (map.safe)
      group.append(
        svg('rect', { x: x - 15, y: y - 15, width: 7, height: 7, fill: '#5DBB6A' }),
        svg('title', {}, ['Safe room seen here']),
      );
    if (map.entry)
      group.append(svg('text', { x, y: y + (map.pit || map.guild || map.side ? 27 : 19), 'font-size': 8, fill: '#42D9CF', 'text-anchor': 'middle' }, ['LANDING']));
    if (map.pit)
      group.append(svg('text', { x, y: y + 18, 'font-size': 8, fill: '#D74747', 'text-anchor': 'middle' }, ['PIT']));
    if (map.guild)
      group.append(svg('text', { x, y: y + 18, 'font-size': 8, fill: '#F5B942', 'text-anchor': 'middle' }, ['GUILD']));
    if (map.side && map.v)
      group.append(svg('text', { x, y: y + 17, 'font-size': 8, fill: '#8D97A5', 'text-anchor': 'middle' }, ['SIDE']));
    group.append(
      svg('title', {}, [
        `${map.d}${map.side ? ' (side area)' : ''}${here ? ' — you are here' : map.v ? ' — visited' : ' — entrance known, unexplored'}`,
      ]),
    );
    if (onSelect) group.addEventListener('click', () => onSelect(map));
    nodes.append(group);
  }
  return wrap;
}

export function districtLegend(): HTMLElement {
  const swatch = (style: string, label: string) => h('span', {}, [h('i', { style }), label]);
  return h('div', { class: 'wt-legend' }, [
    swatch('background:#42D9CF;transform:rotate(45deg) scale(.8)', 'You'),
    swatch('background:#4B5866;transform:rotate(45deg) scale(.8)', 'Visited'),
    swatch('border:1px dashed #8D97A5;transform:rotate(45deg) scale(.8)', 'Known entrance'),
    swatch('background:#5DBB6A', 'Safe room'),
    swatch('background:#F5B942;clip-path:polygon(0 0,100% 0,50% 100%)', 'Way down'),
    swatch('background:#C9B48A;height:3px', 'Road'),
    swatch('background:#4F7FE8;height:3px', 'Waterway'),
    swatch('border-top:2px dotted #8D97A5;height:0', 'Crawlway'),
  ]);
}
