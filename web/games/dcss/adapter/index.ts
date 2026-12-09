// SPDX-License-Identifier: GPL-2.0-or-later
/**
 * Rogue Archive adapter for Dungeon Crawl Stone Soup.
 *
 * DCSS runs in a Web Worker in headless WebTiles mode (see worker.ts and
 * port/rogue-archive-platform.cc). Upstream's own WebTiles client, shipped
 * with the same DCSS version, renders it in an iframe (client-host/), so the
 * game looks and behaves as it does on the official servers. This adapter
 * connects the two, follows the game's messages for the shell (status band,
 * message log, context-aware touch controls), and turns touch commands into
 * DCSS's own keys.
 */
import {
  GAME_API_VERSION,
  type GameAdapter,
  type GameExitPrompt,
  type GameHost,
  type GameInput,
  type GameModule,
  type GameSettingDescriptor,
  type InitializeOptions,
  type Presentation,
  type RuntimeFile,
  type SaveFile,
  waitUntil,
} from '@rogue-archive/game-api';
import { DcssHud } from './hud.ts';
import { DcssRpg, type SheetId } from './rpg.ts';
import { DcssLauncher } from './launcher.ts';
import { SponsorHub } from './sponsor/hub.ts';
import { DceRunLayer } from './sponsor/run-layer.ts';
import {
  BIDS,
  auction,
  chargeBox,
  drift,
  loadState,
  parseDce,
  reconcileBoxes,
  recordSnapshot,
  saveState,
  settleRun,
  sponsorEnv,
  type DceData,
  type Fate,
  type Offer,
  type RunRecord,
  type SponsorState,
} from './sponsor/sponsor-state.ts';
import {
  DCSS_COMMANDS,
  DCSS_TOUCH_LAYOUT,
  controlsFor,
  findCommand,
  KEY,
  TYPE,
  keyInput,
  latchedMove,
  type ControlState,
  type DcssContext,
  type KeyInput,
  type KeySpec,
} from './input.ts';
import { MessageLog, type GameMessage } from './messages.ts';
import type { FromWorker, SavedCharacter, ToWorker } from './protocol.ts';
import { GameTracker, NO_MAP_CONTEXT, parseLines, underfootHere, type MapContext } from './state.ts';

export const GAME_ID = 'dcss';
const FLUSH_TIMEOUT_MS = 8000;
const BUSY_DELAY_MS = 350;
/** The socket path is only a name: the platform layer never opens a real socket. */
const SOCKET = '/tmp/rogue-archive-webtiles.sock';

/** What the client host page (client-host/host.js) offers once loaded. */
interface ClientApi {
  receive(lines: string[]): void;
  key(input: KeyInput): void;
  restart(): void;
  setClasses(classes: string[]): void;
  /** Phones: show or hide the minimap popup; returns whether it is open. */
  toggleMinimap(): boolean;
  relayout(): void;
  /** A control message for the game (upstream comm.send_message). */
  send(msg: string, data?: Record<string, unknown>): void;
  /** A data URL picture of tiles from a tile sheet ('' until the sheets load). */
  tileImage(tiles: readonly number[], tex: number): string;
  /** What a tap on the map does (client-host/host.js tap_policy). */
  setTapMode(mode: 'aim' | 'look' | 'map' | null): void;
}

interface ClientBridge {
  send(text: string): void;
  ready(api: ClientApi): void;
  /** What the client host reads from the client's map (monsters in view, underfoot). */
  mapContext(context: MapContext): void;
  /** Phones: the map's remembered zoom (1 = upstream's own size). */
  zoom: number;
  /** Phones: a pinch ended at this zoom. */
  zoomChanged(zoom: number): void;
  /** The player's own cell was tapped on the map. */
  selfTap(): void;
  /** A target was previewed by a tap while aiming or looking. */
  targetPreview(pos: { x: number; y: number }): void;
}

export interface DcssDebugState {
  context: DcssContext | null;
  inGame: boolean;
  player: Record<string, unknown>;
  popups: string[];
  menus: string[];
  inputMode: number;
  /** Monsters in view and what is underfoot, as the client host reported them. */
  map: MapContext;
  /** The latched modifier for the next direction. */
  latch: 'run' | 'attack' | null;
  /** The engine's structured interface data, for tests. */
  readonly ui: unknown;
  /** The inventory, for tests. */
  readonly items: unknown;
  /** The RPG panel open, if any. */
  readonly sheet: string | null;
  /** The client's document (same origin), for tests. */
  document(): Document | null;
  /** Visible text of the client (map excluded), for tests. */
  text(): string;
}

/** Commands for the RPG interface's panels (`rpg:bag`...), from the dock. */
const RPG = 'rpg:';

/** "a", "Enter", "Ctrl+o" → a key. */
function keySpec(name: string): KeySpec {
  const ctrl = /^Ctrl\+(.)$/.exec(name);
  if (ctrl) return { key: ctrl[1]!, code: `Key${ctrl[1]!.toUpperCase()}`, ctrl: true };
  return { key: name };
}

function findFile(files: RuntimeFile[], path: string): RuntimeFile {
  const file = files.find((candidate) => candidate.path === path);
  if (!file) throw new Error(`Runtime manifest is missing ${path}`);
  return file;
}

class DcssAdapter implements GameAdapter {
  readonly apiVersion = GAME_API_VERSION;
  readonly gameId = GAME_ID;
  readonly capabilities = {
    keyboard: true,
    pointer: true,
    touch: true,
    save: true,
    saveExport: true,
    offline: true,
    audio: false,
  };
  readonly commands = DCSS_COMMANDS;
  readonly touchLayout = DCSS_TOUCH_LAYOUT;
  readonly settings: readonly GameSettingDescriptor[] = [
    {
      key: 'displayMode',
      label: 'Map display',
      description: 'Tiles, or the classic text characters (glyphs).',
      options: [
        { value: 'tiles', label: 'Tiles' },
        { value: 'glyphs', label: 'Text (glyphs)' },
        { value: 'hybrid', label: 'Hybrid' },
      ],
      default: 'tiles',
      appliesOn: 'next-launch',
    },
  ];
  /** DCSS saves (.cs) load in desktop DCSS of the same version, and back. */
  readonly nativeSaveExtensions = ['.cs'] as const;
  readonly resumeHint =
    'DCSS saves when you change level and when you save with S. Pick your character on the start menu to continue.';

  #host: GameHost | null = null;
  #worker: Worker | null = null;
  #frame: HTMLIFrameElement | null = null;
  #client: ClientApi | null = null;
  #mount: HTMLElement | null = null;
  #settings: Record<string, unknown> = {};
  #requestId = 0;
  #pending = new Map<number, (message: FromWorker) => void>();
  #started = false;
  /** Game output that arrived before the client finished loading. */
  #backlog: string[] = [];
  #keyBacklog: KeyInput[] = [];
  #tracker = new GameTracker();
  #log = new MessageLog();
  #layoutSignature = '';
  #busyTimer: ReturnType<typeof setTimeout> | undefined;
  #presentation: Presentation | null = null;
  #hud: DcssHud | null = null;
  /** The RPG interface: action bar, panels, aiming banner (rpg.ts). */
  #rpg: DcssRpg | null = null;
  #tapMode: 'aim' | 'look' | 'map' | null = null;
  #launcher: DcssLauncher | null = null;
  /** Milestone 04: the sponsor's office, the Kettleworks layer and the ledger. */
  #hub: SponsorHub | null = null;
  #runLayer: DceRunLayer | null = null;
  #sponsor: SponsorState = loadState(globalThis.localStorage);
  #dceText = '';
  #dce: DceData | null = null;
  #pendingMemorial: string | undefined;
  #characters: SavedCharacter[] = [];
  /** A game process is running (the launcher is hidden). */
  #playing = false;
  /** The character being started (shown while DCSS prepares). */
  #launchName = '';
  #version = '';
  #drawer = false;
  /** A latched modifier for the next direction. */
  #latch: 'run' | 'attack' | null = null;
  /** Monsters in view and what is underfoot, read by the client host. */
  #map: MapContext = NO_MAP_CONTEXT;
  #cleanup: (() => void)[] = [];
  readonly debug: DcssDebugState;

  constructor() {
    const tracker = this.#tracker;
    this.debug = {
      map: NO_MAP_CONTEXT,
      latch: null,
      context: null,
      get inGame() {
        return tracker.inGame;
      },
      get player() {
        return { ...tracker.player };
      },
      get popups() {
        return [...tracker.popups];
      },
      get menus() {
        return [...tracker.menus];
      },
      get inputMode() {
        return tracker.inputMode;
      },
      get ui() {
        return tracker.ui;
      },
      get items() {
        return tracker.inventory.items();
      },
      sheet: null,
      document: () => this.#frame?.contentDocument ?? null,
      text: () => this.#frame?.contentDocument?.body.innerText ?? '',
    };
    Object.defineProperties(this.debug, {
      map: { get: () => ({ ...this.#map }), enumerable: true },
      latch: { get: () => this.#latch, enumerable: true },
      sheet: { get: () => this.#rpg?.openSheet ?? null, enumerable: true },
    });
  }

  async initialize(host: GameHost, options: InitializeOptions): Promise<void> {
    this.#host = host;
    this.#settings = options.settings;
    this.#mount = options.mount;
    const { runtime, runtimeBaseUrl, signal } = options;
    this.#version = runtime.upstream.tag;

    if (typeof WebAssembly !== 'object' || typeof DecompressionStream !== 'function') {
      throw Object.assign(new Error('This browser does not support WebAssembly.'), { kind: 'unsupported' });
    }
    const url = (file: RuntimeFile) => new URL(file.path, runtimeBaseUrl).href;
    const verified = (path: string) => {
      const file = findFile(runtime.files, path);
      return { url: url(file), file };
    };

    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'dcss' });
    this.#worker = worker;
    const ready = new Promise<void>((resolve, reject) => {
      worker.onmessage = (event: MessageEvent<FromWorker>) => {
        const message = event.data;
        if (message.type === 'ready') {
          this.#characters = message.characters;
          resolve();
        } else if (message.type === 'error' && !this.#started) {
          reject(
            Object.assign(new Error(message.error.message), {
              kind: message.error.kind,
              action: message.error.action,
            }),
          );
        }
        this.#onWorkerMessage(message);
      };
      worker.onerror = (event) => {
        event.preventDefault();
        reject(
          Object.assign(new Error(event.message || 'The game worker failed to start.'), { kind: 'crash' }),
        );
      };
    });
    signal.addEventListener('abort', () => void this.shutdown(), { once: true });
    this.#post({
      type: 'init',
      glue: verified('crawl.mjs'),
      wasm: verified('crawl.wasm.gzip'),
      data: verified('crawl-data.data.gzip'),
    });

    // Upstream's client, in a frame of its own (its scripts and styles stay
    // out of the shell's page). It is same-origin: the bridge is a property.
    const frame = document.createElement('iframe');
    frame.className = 'dcss-client';
    frame.title = 'Dungeon Crawl Stone Soup';
    frame.setAttribute('allow', 'fullscreen');
    frame.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;border:0;display:block;background:#000';
    const clientReady = new Promise<void>((resolve) => {
      const bridge: ClientBridge = {
        send: (text) => this.#post({ type: 'send', text }),
        ready: (api) => {
          this.#client = api;
          resolve();
        },
        mapContext: (context) => {
          this.#map = context;
          this.#publishContext();
        },
        zoom: Number(this.#settings.mapZoom) || 1,
        zoomChanged: (zoom) => {
          this.#settings = { ...this.#settings, mapZoom: zoom };
          this.#host?.emit({ type: 'setting-changed', key: 'mapZoom', value: zoom });
        },
        selfTap: () => this.#rpg?.selfTap(),
        targetPreview: () => undefined,
      };
      (frame as HTMLIFrameElement & { raBridge?: ClientBridge }).raBridge = bridge;
    });
    frame.src = new URL('client/index.html', runtimeBaseUrl).href;
    options.mount.append(frame);
    this.#frame = frame;

    await Promise.all([ready, clientReady]);
    if (signal.aborted) return;
    this.#rpg = new DcssRpg(
      options.mount,
      {
        send: (msg, data) => this.#client?.send(msg, data),
        keys: (keys) => {
          for (const key of keys) this.#press(keyInput(keySpec(key)));
        },
        menuThen: (first, tag, then, prompt) => this.#menuThen(first, tag, then, prompt),
        tile: (tiles, tex) => this.#client?.tileImage(tiles, tex) ?? '',
        haptic: () => undefined,
      },
      () => this.#applyPresentation(),
    );
    this.#rpg.listenForKeys(frame.contentWindow);
    this.#runLayer = new DceRunLayer(options.mount, {
      send: (msg, data) => this.#client?.send(msg, data),
    });
    this.#attachFrameEvents(frame);
    this.#applyPresentation();
    host.emit({ type: 'status', status: { stage: 'ready' } });
  }

  async start(): Promise<void> {
    if (this.#started) return;
    this.#started = true;
    this.#showLauncher();
  }

  /** The start screen: continue a saved character or create one (like a WebTiles lobby). */
  #showLauncher(exitReason?: string): void {
    const mount = this.#mount;
    if (!mount) return;
    this.#playing = false;
    this.#launcher ??= new DcssLauncher(mount, this.#version, String(this.#settings.lastName ?? ''), {
      start: (name) => this.#launch(name),
      sponsor: () => this.#showHub(),
    });
    this.#launcher.show(this.#characters, exitReason);
    this.#publishContext(true);
  }

  /** The sponsor's office, optionally with the run that was just settled. */
  #showHub(settled?: RunRecord): void {
    const mount = this.#mount;
    if (!mount) return;
    this.#sponsor = loadState(globalThis.localStorage);
    this.#hub ??= new SponsorHub(mount, {
      auction: (crawlerId, offer) => this.#auction(crawlerId, offer),
      stake: (run) => this.#stake(run),
      wait: () => {
        this.#sponsor = drift(loadState(globalThis.localStorage));
        saveState(globalThis.localStorage, this.#sponsor);
        return this.#sponsor;
      },
      close: () => this.#hub?.hide(),
    });
    this.#hub.show(this.#sponsor, settled);
  }

  /** Milestone 05: bid for a crawler's sponsor slot (the ledger is saved at once). */
  #auction(crawlerId: string, offer: Offer) {
    const state = loadState(globalThis.localStorage);
    const taken = [...this.#characters.map((c) => c.name), ...Object.keys(state.active)];
    const result = auction(state, crawlerId, offer, taken);
    // Winning clears the ledger's memorial: the cache goes to this crawler.
    if (result.won) this.#pendingMemorial = state.memorial;
    this.#sponsor = result.state;
    saveState(globalThis.localStorage, this.#sponsor);
    return result;
  }

  /** The slot is won: the player takes control of the crawler (an Earth-origin Human). */
  #stake(run: RunRecord): void {
    const env = sponsorEnv(this.#sponsor, run, this.#pendingMemorial);
    this.#pendingMemorial = undefined;
    this.#hub?.hide();
    // The job underneath is replaced by the background (dce.lua dce_give_background).
    const extra = ['-species', 'Human', '-background', 'Wanderer'];
    this.#launch(run.name, extra, { DCE_SPONSOR: env });
  }

  /** Keeps the ledger's copy of the crawler's run up to date; settles it when they leave the Works. */
  #trackDce(): void {
    const text = this.#tracker.ui.dce;
    if (text === this.#dceText) return;
    this.#dceText = text;
    this.#dce = parseDce(text);
    const name = this.#launchName;
    if (!this.#dce || !this.#sponsor.active[name]) return;
    let next = recordSnapshot(this.#sponsor, name, this.#dce);
    const sent = this.#dce.run?.boxes_sent;
    if (typeof sent === 'number') {
      const fixed = reconcileBoxes(next, name, sent);
      next = fixed.state;
      if (fixed.refunded > 0)
        this.#runLayer?.toast(
          'Ledger',
          `The game resumed from its last save: ${fixed.refunded} cr refunded for a box that never arrived.`,
          'warn',
        );
    }
    if (this.#dce.run?.left) {
      // The Works chapter settles once; the crawler stays in play.
      const had = !!next.active[name]?.chapter;
      next = settleRun(next, name);
      const chapter = next.active[name]?.chapter;
      if (!had && chapter) this.#runLayer?.toast('Ledger', chapter.lines.join(' '), 'good');
    }
    this.#sponsor = next;
    saveState(globalThis.localStorage, next);
  }

  /** The game ended (death, abandonment): settle a sponsored crawler and show the office. */
  #settleOnExit(reason: string): RunRecord | undefined {
    const name = this.#launchName;
    // Escaping the dungeon by the arrival stairs ("bailed out") or winning ends the run alive.
    const fates: Record<string, Exclude<Fate, 'alive'>> = {
      dead: 'dead',
      quit: 'quit',
      'bailed out': 'out',
      won: 'out',
    };
    const fate = fates[reason];
    if (!fate) return undefined;
    const before = this.#sponsor;
    const wasActive = !!before.active[name];
    const next = settleRun(before, name, fate);
    if (next === before) return undefined;
    this.#sponsor = next;
    saveState(globalThis.localStorage, next);
    return wasActive ? next.history[next.history.length - 1] : undefined;
  }

  #launch(name: string, extraArgs: string[] = [], env?: Record<string, string>): void {
    this.#sponsor = loadState(globalThis.localStorage);
    this.#dceText = '';
    this.#dce = null;
    this.#launcher?.showPreparing(name);
    this.#launchName = name;
    this.#playing = true;
    this.#settings = { ...this.#settings, lastName: name };
    this.#host?.emit({ type: 'setting-changed', key: 'lastName', value: name });
    const display = String(this.#settings.displayMode ?? 'tiles');
    const args = [
      '-headless',
      '-webtiles-socket',
      SOCKET,
      '-await-connection',
      // A WebTiles server always names the player: that save loads, or a new
      // character with this name is created.
      '-name',
      name,
      '-extra-opt-last',
      `tile_display_mode=${['tiles', 'glyphs', 'hybrid'].includes(display) ? display : 'tiles'}`,
      ...extraArgs,
    ];
    this.#post({ type: 'start', args, ...(env ? { env } : {}) });
    this.#publishContext(true);
    this.#focusClient();
  }

  sendInput(input: GameInput): void {
    if (!this.#playing) return;
    if (input.type === 'key') {
      this.#press(input);
      return;
    }
    if (input.type === 'text') {
      for (const char of input.text) {
        this.#press(keyInput({ key: char === '\n' ? 'Enter' : char }));
      }
      return;
    }
    if (input.type !== 'command') return;
    if (input.commandId.startsWith(RPG)) {
      this.#rpg?.toggle(input.commandId.slice(RPG.length) as SheetId);
      return;
    }
    // Latches for the next direction: Run (Shift) and Attack (Ctrl), one at a time.
    if (input.commandId === 'run' || input.commandId === 'attack') {
      const latch = input.commandId;
      this.#latch = this.#latch === latch ? null : latch;
      this.#publishContext(true);
      return;
    }
    if (input.commandId.startsWith(KEY)) {
      this.#press(keyInput({ key: input.commandId.slice(KEY.length) }));
      return;
    }
    if (input.commandId.startsWith(TYPE)) {
      for (const key of input.commandId.slice(TYPE.length)) this.#press(keyInput({ key }));
      this.#press(keyInput({ key: 'Enter' }));
      return;
    }
    const command = findCommand(input.commandId);
    if (!command) return;
    let spec = command.keys;
    if (this.#latch && command.id.startsWith('move-')) {
      spec = latchedMove(command.id, this.#latch) ?? spec;
      this.#latch = null;
      this.#publishContext(true);
    }
    this.#press(keyInput(spec));
  }

  #press(input: KeyInput): void {
    if (!this.#client) {
      this.#keyBacklog.push(input);
      return;
    }
    this.#client.key(input);
  }

  exitPrompt(): GameExitPrompt | null {
    if (!this.#playing || !this.#tracker.inGame) return null;
    return {
      message:
        'DCSS saves your character when you change level. Save and leave keeps everything up to now; leaving without saving goes back to that save.',
      options: [
        { id: 'save', label: 'Save and leave', primary: true },
        { id: 'leave', label: 'Leave without saving', destructive: true },
      ],
    };
  }

  /** Save and leave: DCSS's own save and exit (`S`, then yes), back at the start screen. */
  async exitWith(optionId: string): Promise<void> {
    if (optionId !== 'save') return;
    const context = () => this.#tracker.context();
    // Back to the map first: close --more--, menus, popups and prompts.
    for (let i = 0; i < 12 && context() !== 'map'; i++) {
      if (context() !== 'busy') this.sendInput({ type: 'command', commandId: 'cancel' });
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (context() !== 'map') throw new Error('DCSS is not ready for a command.');
    this.sendInput({ type: 'command', commandId: 'save' });
    await waitUntil(() => context() === 'yesno', 10_000, "DCSS's save question");
    this.sendInput({ type: 'command', commandId: 'yes' });
    await waitUntil(() => !this.#playing, 30_000, 'Saving');
  }

  async persist(): Promise<void> {
    if (!this.#worker) return;
    const reply = await this.#request<'flushed'>((id) => ({ type: 'flush', id }), FLUSH_TIMEOUT_MS);
    if (reply.error) throw new Error(reply.error);
  }

  setVisible(visible: boolean): void {
    if (!visible)
      void this.persist().catch((error: unknown) => this.#host?.logger.warn('persist failed', error));
  }

  setPresentation(presentation: Presentation): void {
    this.#presentation = presentation;
    this.#applyPresentation();
  }

  /** Phone layout: the status band on top, the client in the space the controls leave. */
  #applyPresentation(): void {
    const frame = this.#frame;
    const mount = this.#mount;
    if (!frame || !mount) return;
    const presentation = this.#presentation;
    const compact = !!presentation?.compact;
    const bar = Math.round(this.#rpg?.height ?? 0);
    if (!compact) {
      this.#hud?.destroy();
      this.#hud = null;
      this.#drawer = false;
      frame.style.inset = '0 auto auto 0';
      frame.style.width = '100%';
      frame.style.height = `calc(100% - ${bar}px)`;
      this.#rpg?.place(0, 0);
      this.#runLayer?.place(0, bar);
    } else {
      if (!this.#hud) {
        this.#hud = new DcssHud(
          mount,
          () => this.#setDrawer(!this.#drawer),
          () => this.#hud?.setMapOpen(this.#client?.toggleMinimap() ?? false),
        );
      }
      const rect = mount.getBoundingClientRect();
      const portrait = rect.height > rect.width;
      this.#hud.setReserve(presentation.topRightReserve ?? 0, portrait);
      this.#hud.update(this.#tracker.player);
      this.#hud.setExpanded(this.#drawer);
      const insets = presentation.insets;
      const top = Math.round(this.#hud.height);
      const left = Math.round(insets.left);
      const right = Math.round(insets.right);
      const bottom = Math.round(insets.bottom);
      // An iframe is a replaced element: with width/height "auto" it would take
      // its default 300x150 size, not the space between the insets.
      frame.style.inset = `${top}px auto auto ${left}px`;
      frame.style.width = `calc(100% - ${left + right}px)`;
      frame.style.height = `calc(100% - ${top + bottom + bar}px)`;
      this.#rpg?.place(top, bottom);
      this.#runLayer?.place(top, bottom + bar);
    }
    this.#client?.setClasses(
      [compact ? 'compact' : '', compact && this.#drawer ? 'drawer' : ''].filter(Boolean),
    );
  }

  /** Phones: the stats panel opens over the map; the client re-fits around it. */
  #setDrawer(open: boolean): void {
    this.#drawer = open;
    this.#applyPresentation();
    this.#client?.relayout();
  }

  applySetting(key: string, value: string | number): void {
    this.#settings = { ...this.#settings, [key]: value };
  }

  async exportSaves(): Promise<SaveFile[]> {
    const reply = await this.#request<'exported'>((id) => ({ type: 'export', id }), FLUSH_TIMEOUT_MS * 2);
    if (reply.error) throw new Error(reply.error);
    return reply.files;
  }

  async importSaves(files: SaveFile[]): Promise<void> {
    const reply = await this.#request<'imported'>(
      (id) => ({ type: 'import', id, files }),
      FLUSH_TIMEOUT_MS * 2,
    );
    if (reply.error) throw new Error(reply.error);
  }

  #shutdownPromise: Promise<void> | null = null;

  shutdown(): Promise<void> {
    this.#shutdownPromise ??= this.#shutdown();
    return this.#shutdownPromise;
  }

  async #shutdown(): Promise<void> {
    const worker = this.#worker;
    if (!worker) return;
    if (this.#started) {
      try {
        await this.persist();
      } catch (error) {
        this.#host?.logger.warn('Could not persist before shutdown', error);
      }
    }
    worker.terminate();
    this.#worker = null;
    for (const cleanup of this.#cleanup.splice(0)) cleanup();
    clearTimeout(this.#busyTimer);
    this.#hud?.destroy();
    this.#hud = null;
    this.#rpg?.destroy();
    this.#rpg = null;
    this.#runLayer?.destroy();
    this.#runLayer = null;
    this.#hub?.destroy();
    this.#hub = null;
    this.#launcher?.destroy();
    this.#launcher = null;
    this.#frame?.remove();
    this.#frame = null;
    this.#client = null;
    for (const resolve of this.#pending.values())
      resolve({ type: 'flushed', id: -1, error: 'Game stopped.' });
    this.#pending.clear();
  }

  #post(message: ToWorker): void {
    this.#worker?.postMessage(message);
  }

  #request<T extends 'flushed' | 'exported' | 'imported'>(
    build: (id: number) => ToWorker,
    timeoutMs: number,
  ): Promise<Extract<FromWorker, { type: T }>> {
    const id = ++this.#requestId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error('The game did not respond in time.'));
      }, timeoutMs);
      this.#pending.set(id, (message) => {
        clearTimeout(timer);
        resolve(message as Extract<FromWorker, { type: T }>);
      });
      this.#post(build(id));
    });
  }

  #onWorkerMessage(message: FromWorker): void {
    const host = this.#host;
    switch (message.type) {
      case 'messages':
        this.#observe(message.lines);
        if (this.#client) {
          if (this.#backlog.length) this.#client.receive(this.#backlog.splice(0));
          this.#client.receive(message.lines);
          for (const key of this.#keyBacklog.splice(0)) this.#client.key(key);
        } else {
          this.#backlog.push(...message.lines);
        }
        break;
      case 'game-over':
        this.#tracker.apply({ msg: 'dump' });
        this.#publishContext();
        break;
      case 'status':
        host?.emit({ type: 'status', status: message.status });
        break;
      case 'error':
        if (this.#started) host?.emit({ type: 'error', error: message.error });
        break;
      case 'exit':
        // The game process ended; the worker has a fresh one ready.
        this.#tracker.reset();
        this.#map = NO_MAP_CONTEXT;
        this.#latch = null;
        this.#client?.restart();
        this.#characters = message.characters;
        this.#showLauncher(message.reason);
        {
          const settled = this.#settleOnExit(message.reason);
          if (settled) this.#showHub(settled);
        }
        this.#runLayer?.update({ ready: false, playing: false, dce: null });
        host?.logger.info(
          `Game process ended (${message.reason}${message.message ? `: ${message.message}` : ''})`,
        );
        break;
      case 'log':
        if (message.level === 'error') host?.logger.error(message.text);
        else host?.logger.debug(message.text);
        break;
      case 'flushed':
      case 'exported':
      case 'imported': {
        const resolve = this.#pending.get(message.id);
        if (resolve) {
          this.#pending.delete(message.id);
          resolve(message);
        }
        break;
      }
      case 'ready':
        break;
      case 'characters':
        this.#characters = message.characters;
        if (this.#launcher?.visible) this.#launcher.show(this.#characters);
        break;
    }
  }

  /** Follows the game's output for the shell: context, status, message log. */
  #observe(lines: string[]): void {
    let changed = false;
    for (const message of parseLines(lines)) {
      if (this.#tracker.apply(message)) changed = true;
      if (message.msg === 'dce_event') this.#dceEvent((message as { data?: unknown }).data);
      if (message.msg === 'msgs') {
        const update = this.#log.apply(
          message as { messages?: GameMessage[]; rollback?: number; old_msgs?: number },
        );
        if (update) {
          this.#host?.emit({ type: 'message-log', reset: update.reset, entries: update.entries });
          changed = true;
        }
      }
    }
    if (!changed) return;
    this.#hud?.update(this.#tracker.player);
    this.#publishContext();
    this.#updateRpg();
  }

  /** A game event for the run layer; a delivered sponsor box is charged to the ledger. */
  #dceEvent(data: unknown): void {
    const event = data as { type?: string; cost?: number; seq?: number } | null;
    if (event?.type === 'box' && typeof event.cost === 'number') {
      const name = this.#launchName;
      if (this.#sponsor.active[name]) {
        const seq = typeof event.seq === 'number' ? event.seq : undefined;
        this.#sponsor = chargeBox(loadState(globalThis.localStorage), name, event.cost, seq);
        saveState(globalThis.localStorage, this.#sponsor);
      }
    }
    this.#runLayer?.event(data);
  }

  /** Brings the RPG interface up to date with the game; re-fits the frame if the bar appeared or went. */
  #updateRpg(): void {
    const rpg = this.#rpg;
    if (!rpg) return;
    const before = rpg.height;
    const tracker = this.#tracker;
    rpg.update({
      context: this.#playing ? (this.debug.context ?? tracker.context()) : 'launcher',
      ui: tracker.ui,
      items: tracker.inventory.items(),
      player: tracker.player,
      map: this.#map,
      aimPrompt: tracker.aimPrompt,
    });
    if (rpg.height !== before) this.#applyPresentation();
    this.#trackDce();
    const context = this.#playing ? (this.debug.context ?? tracker.context()) : 'launcher';
    const run = this.#sponsor.active[this.#launchName];
    this.#runLayer?.update({
      ready: context === 'map' && !rpg.openSheet,
      playing: this.#playing && tracker.inGame && context !== 'game-over',
      dce: this.#dce,
      credits: this.#sponsor.credits,
      priceFactor: BIDS[run?.bid ?? 'standard'].boxes,
      sponsored: !!run,
    });
  }

  /**
   * Presses `first`, waits for the menu tagged `tag`, then presses `then`.
   * If the game refuses the command (no menu opens), nothing more is pressed,
   * so the next keys never become commands of their own.
   */
  async #menuThen(first: string, tag: string, then: readonly string[], prompt = false): Promise<boolean> {
    this.#press(keyInput(keySpec(first)));
    const ready = (): boolean =>
      this.#tracker.menu?.tag === tag || (prompt && this.#tracker.context() === 'prompt');
    try {
      await waitUntil(ready, 2000, `the ${tag} menu`);
    } catch {
      // Never leave the game sitting in an unexpected prompt or menu.
      const context = this.#tracker.context();
      if (context === 'prompt' || context === 'menu') this.#press(keyInput(keySpec('Escape')));
      return false;
    }
    for (const key of then) this.#press(keyInput(keySpec(key)));
    return true;
  }

  /**
   * Publishes the controls for what the game is waiting for. Brief "busy"
   * moments (the game working between inputs) are debounced so the dock does
   * not flicker during runs, travel and animations.
   */
  #publishContext(force = false): void {
    const context = this.#playing ? this.#tracker.context() : 'launcher';
    clearTimeout(this.#busyTimer);
    if (context === 'busy' && !force) {
      this.#busyTimer = setTimeout(() => this.#emitContext('busy'), BUSY_DELAY_MS);
      return;
    }
    this.#emitContext(context, force);
  }

  #emitContext(context: DcssContext, force = false): void {
    this.debug.context = context;
    const tap = context === 'aim' ? 'aim' : context === 'look' ? 'look' : context === 'map' ? 'map' : null;
    if (tap !== this.#tapMode) {
      this.#tapMode = tap;
      this.#client?.setTapMode(tap);
    }
    this.#updateRpg();
    // Cover the client with a progress screen until DCSS shows something.
    if (this.#playing) {
      if (context === 'loading') this.#launcher?.showPreparing(this.#launchName);
      else if (this.#launcher?.preparing) this.#launcher.hide();
    }
    const layout = controlsFor(context, this.#controlState());
    const signature = JSON.stringify([context, layout]);
    if (signature === this.#layoutSignature && !force) return;
    this.#layoutSignature = signature;
    this.#host?.emit({ type: 'touch-layout', layout, context });
    this.#host?.emit({
      type: 'input-context',
      context: {
        textEntry: context === 'text' || context === 'start' || context === 'prompt',
        mode: context,
      },
    });
  }

  #controlState(): ControlState {
    const tracker = this.#tracker;
    const player = tracker.player;
    return {
      hp: player.hp ?? 0,
      hpMax: player.hp_max ?? 0,
      run: this.#latch === 'run',
      attack: this.#latch === 'attack',
      map: { ...this.#map, underfoot: underfootHere(this.#map, player.place) },
      quiver: player.quiver_desc,
      escape: tracker.orb || tracker.zotLow,
      caster: tracker.caster,
      menu: tracker.menu,
      statPrompt: tracker.statPrompt,
      startKeys: tracker.startKeys,
      confirmWord: tracker.confirmWord,
      floor: tracker.ui.floor.length,
    };
  }

  #focusClient(): void {
    this.#frame?.contentWindow?.focus();
  }

  #attachFrameEvents(frame: HTMLIFrameElement): void {
    // The client fits itself to its window: resize it with the frame.
    const observer = new ResizeObserver(() => this.#client?.relayout());
    observer.observe(frame);
    this.#cleanup.push(() => observer.disconnect());
  }
}

export function createAdapter(): GameAdapter & { readonly debug: DcssDebugState } {
  return new DcssAdapter();
}

const module: GameModule = { createAdapter };
export default module;
