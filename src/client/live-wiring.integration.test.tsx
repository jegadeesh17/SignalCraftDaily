import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Placement } from '../shared/engine';
import { createHttpApi } from './api/http';
import { ALL_FEATURES } from './boot';
import type { ClientServices } from './boot';
import { SplashApp } from './components/SplashApp';
import { GameApp } from './game/GameApp';
import { setReducedMotion } from './testing';

interface RequestCtx {
  userId?: string;
  username?: string;
  postId?: string;
  subredditName: string;
}

interface FakeReddit {
  commentAsPlayer(postId: string, text: string): Promise<{ commentId: string }>;
  currentFlair(username: string): Promise<string | null>;
  setFlairText(username: string, text: string | null): Promise<'ok' | 'unavailable'>;
  callsTo(method: string): Array<{ method: string; args: unknown[] }>;
  failWith(method: string, failure: Error | 'unavailable' | null): void;
}

interface Store {
  bindPost(postId: string, puzzle: number): Promise<void>;
  stats(puzzle: number, par: number): Promise<{ solvers: number; atParPercent: number | null }>;
}

interface ServerApp {
  request(input: string, init?: RequestInit): Promise<Response>;
}

const LAUNCH = '2026-12-08';
const DAY_1 = new Date('2026-12-08T10:00:00Z');
const DAY_2 = new Date('2026-12-09T10:00:00Z');
const DAY_3 = new Date('2026-12-10T10:00:00Z');
const POST_1 = 't3_day1';
const POST_2 = 't3_day2';
const ADA: RequestCtx = { userId: 't2_ada', username: 'ada', postId: POST_1, subredditName: 'test_sub' };
const LOGGED_OUT: RequestCtx = { postId: POST_1, subredditName: 'test_sub' };

/** Runtime server loader so the client tsconfig stays decoupled from server sources. */
async function loadServerModules() {
  const mod = (p: string) => import(/* @vite-ignore */ ['..', 'server', p].join('/'));
  const [appMod, svcMod, redditMod, redisMod, storeMod] = await Promise.all([
    mod('app'),
    mod('game/service'),
    mod('platform/fake-reddit'),
    mod('store/memory-redis'),
    mod('store/results'),
  ]);
  return {
    createApp: appMod.createApp as (deps: { service: unknown; readCtx: () => RequestCtx }) => ServerApp,
    createGameService: svcMod.createGameService as (deps: {
      store: Store;
      reddit: FakeReddit;
      clock: () => Date;
      launch: string;
    }) => unknown,
    createFakeReddit: redditMod.createFakeReddit as () => FakeReddit,
    createMemoryRedis: redisMod.createMemoryRedis as (now: () => Date) => unknown,
    createResultStore: storeMod.createResultStore as (redis: unknown, opts?: { now?: () => Date }) => Store,
  };
}

async function createWiredRig(options: { startCtx?: RequestCtx; startTime?: Date; canComment?: boolean } = {}) {
  const mods = await loadServerModules();
  let now = options.startTime ?? DAY_1;
  let ctx = options.startCtx ?? ADA;
  const redis = mods.createMemoryRedis(() => now);
  const store = mods.createResultStore(redis, { now: () => now });
  await store.bindPost(POST_1, 1);
  await store.bindPost(POST_2, 2);
  const reddit = mods.createFakeReddit();
  const service = mods.createGameService({ store, reddit, clock: () => now, launch: LAUNCH });
  const app = mods.createApp({ service, readCtx: () => ctx });

  const fetchSpy = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
    Promise.resolve(app.request(String(input), init)),
  );
  vi.stubGlobal('fetch', fetchSpy);

  const platform = {
    expand: vi.fn(),
    canCommentAsPlayer: vi.fn(() => Promise.resolve(options.canComment ?? true)),
    showLogin: vi.fn(),
    copy: vi.fn(() => Promise.resolve()),
  };
  const services: ClientServices = {
    api: createHttpApi(),
    platform,
    features: ALL_FEATURES,
  };

  return {
    services,
    platform,
    reddit,
    store,
    redis,
    fetchSpy,
    setNow: (next: Date) => {
      now = next;
    },
    viewAs: (next: RequestCtx) => {
      ctx = next;
    },
  };
}

const cell = (r: number, c: number): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`);
  if (!el) throw new Error(`no cell ${r}:${c}`);
  return el;
};
const tap = (r: number, c: number) => fireEvent.click(cell(r, c));
const focusCell = (r: number, c: number) => act(() => cell(r, c).focus());
const trayButton = (name: RegExp) => screen.getByRole('button', { name });
const run = () => fireEvent.click(screen.getByRole('button', { name: 'Run pulse' }));
const panel = () => screen.findByRole('group', { name: /Panel, 6 by 6/ });
const logRegion = () => screen.findByRole('region', { name: 'Daily log' }, { timeout: 4000 });

/** Places an over-Par (4-part) solving circuit for puzzle #1 (Par 3). */
function placeOverParForPuzzle1() {
  tap(5, 1);
  tap(5, 1);
  tap(5, 1);
  tap(5, 5);
  tap(5, 5);
  // Spare bend on an unused cell that does not block any pulse.
  tap(0, 5);
  fireEvent.click(trayButton(/^Splitter/));
  tap(2, 1);
}

/** Places Par (3-part) solving circuit for puzzle #1. */
function placeParForPuzzle1() {
  tap(5, 1);
  tap(5, 1);
  tap(5, 1);
  tap(5, 5);
  tap(5, 5);
  fireEvent.click(trayButton(/^Splitter/));
  tap(2, 1);
}

const PUZZLE_2_SOLUTION: Placement[] = [
  { row: 3, col: 4, part: 'inverter', orientation: 0 },
  { row: 3, col: 3, part: 'bend', orientation: 2 },
  { row: 2, col: 3, part: 'splitter', orientation: 3 },
  { row: 2, col: 2, part: 'inverter', orientation: 0 },
];

beforeEach(() => {
  localStorage.clear();
  setReducedMotion(true);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('end-to-end UI wiring through the live HTTP adapter and Hono server', () => {
  it('AC-20, AC-21, AC-113, AC-114, AC-73: SplashApp renders signed-in streak, archive and logged-out states from real storage', async () => {
    const rig = await createWiredRig();

    // New signed-in player on Day 1: streak 0, 0 solvers.
    const first = render(<SplashApp services={rig.services} />);
    expect(await screen.findByText('Streak 0')).toBeTruthy();
    expect(screen.getByText('Be the first to solve')).toBeTruthy();
    expect(first.container.querySelector('main')?.getAttribute('data-auth')).toBe('signed-in');

    // Logged-out viewer on Day 1: distinct card, no streak/rank, Play expands.
    cleanup();
    rig.viewAs(LOGGED_OUT);
    const guest = render(<SplashApp services={rig.services} />);
    expect(await screen.findByText(/Not logged in/)).toBeTruthy();
    expect(guest.container.querySelector('main')?.getAttribute('data-auth')).toBe('logged-out');
    expect(screen.queryByText(/^Streak\s+\d+$/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(rig.platform.expand).toHaveBeenCalledTimes(1);

    // Ada solves Day 1 via live HTTP API, then views Day 1 on Day 2 (archive) and Day 2 (new).
    cleanup();
    rig.viewAs(ADA);
    await rig.services.api.solve({
      puzzle: 1,
      placements: [
        { row: 2, col: 1, part: 'splitter', orientation: 0 },
        { row: 5, col: 1, part: 'bend', orientation: 2 },
        { row: 5, col: 5, part: 'bend', orientation: 1 },
      ],
    });
    rig.setNow(DAY_2);
    render(<SplashApp services={rig.services} />);
    expect(await screen.findByText(/Archive/)).toBeTruthy();
    expect(screen.getByText('Streak 1')).toBeTruthy();
    expect(screen.getByText('Par')).toBeTruthy();
    expect(screen.getByText('3 parts')).toBeTruthy();

    // Unbound post surfaces an error rather than crashing.
    cleanup();
    rig.viewAs({ ...ADA, postId: 't3_missing' });
    render(<SplashApp services={rig.services} />);
    expect(await screen.findByText('No puzzle on this post')).toBeTruthy();
  });

  it('AC-24, AC-48, AC-57, AC-80, AC-111, AC-112, AC-117, AC-82, AC-83, AC-85, AC-118: full solve, flair, share, improve and revisit loop', async () => {
    const rig = await createWiredRig();
    await rig.reddit.setFlairText('ada', 'Trackmaster');

    // First visit starts tutorial, marks done on server, then opens puzzle #1.
    render(<GameApp services={rig.services} />);
    await screen.findByRole('heading', { name: /Practice/ });
    tap(1, 1);
    tap(1, 1);
    tap(1, 1);
    run();
    fireEvent.click(await screen.findByRole('button', { name: 'Play today’s puzzle' }, { timeout: 3000 }));
    await panel();

    // Solve over Par (4 parts) -> server verifies -> end card shows streak 1, early-solver stats, flair prompt.
    placeOverParForPuzzle1();
    run();
    const log = await logRegion();
    expect(within(log).getByText('1')).toBeTruthy();
    expect(within(log).getByText('day streak')).toBeTruthy();
    expect(within(log).getByText('Early solver · 1 solved')).toBeTruthy();
    expect(within(log).getByText(/4 parts · Par\s*3/)).toBeTruthy();

    const note = within(log).getByText(/This replaces your current flair, “Trackmaster”/);
    expect(note.getAttribute('role')).toBe('note');
    expect(note.className).toBe('flair-info');

    // Accept flair -> FakeReddit receives streak flair; toggle off -> FakeReddit restores Trackmaster.
    fireEvent.click(within(log).getByRole('button', { name: 'Show my streak as flair' }));
    const switchOn = await within(log).findByRole('switch', { name: 'Streak flair' });
    expect(switchOn.getAttribute('aria-checked')).toBe('true');
    expect(await rig.reddit.currentFlair('ada')).toBe('SignalCraft streak 1');

    fireEvent.click(switchOn);
    await waitFor(async () => expect(await rig.reddit.currentFlair('ada')).toBe('Trackmaster'));

    // Share -> FakeReddit receives server-built 3-line comment; confirmation shown.
    fireEvent.click(within(log).getByRole('button', { name: 'Share result' }));
    expect(await within(log).findByRole('button', { name: 'Shared' })).toBeTruthy();
    expect(within(log).getByText('Comment posted on this puzzle')).toBeTruthy();
    expect(rig.reddit.callsTo('commentAsPlayer')).toHaveLength(1);

    // Improve from 4 parts to 3 parts (Par) -> confirmation disappears and Share re-enables.
    fireEvent.click(within(log).getByRole('button', { name: 'Improve' }));
    await panel();
    focusCell(0, 5);
    fireEvent.keyDown(cell(0, 5), { key: 'Delete' });
    run();

    const improvedLog = await logRegion();
    expect(within(improvedLog).getByText(/3 parts · Par\s*3/)).toBeTruthy();
    expect(within(improvedLog).queryByText('Comment posted on this puzzle')).toBeNull();
    const reShare = within(improvedLog).getByRole('button', { name: 'Share result' }) as HTMLButtonElement;
    expect(reShare.disabled).toBe(false);
    fireEvent.click(reShare);
    expect(await within(improvedLog).findByRole('button', { name: 'Shared' })).toBeTruthy();
    expect(rig.reddit.callsTo('commentAsPlayer')).toHaveLength(2);

    // Reopening the post later skips tutorial, keeps Shared disabled without confirmation block, and restores flair toggle.
    cleanup();
    localStorage.clear();
    render(<GameApp services={rig.services} />);
    const revisited = await logRegion();
    expect(screen.queryByRole('heading', { name: /Practice/ })).toBeNull();
    expect((within(revisited).getByRole('button', { name: 'Shared' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(revisited).queryByText('Comment posted on this puzzle')).toBeNull();
    expect(within(revisited).getByRole('switch', { name: 'Streak flair' }).getAttribute('aria-checked')).toBe('false');
  });

  it('AC-81, AC-84: comment failure returns server text to copy box and unavailable flair degrades quietly', async () => {
    const rig = await createWiredRig();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await rig.services.api.tutorialDone();
    rig.reddit.failWith('commentAsPlayer', new Error('declined'));
    rig.reddit.failWith('setFlairText', 'unavailable');

    render(<GameApp services={rig.services} />);
    await panel();
    placeParForPuzzle1();
    run();
    const log = await logRegion();

    fireEvent.click(within(log).getByRole('button', { name: 'Show my streak as flair' }));
    expect(await within(log).findByText('Flair unavailable here')).toBeTruthy();

    fireEvent.click(within(log).getByRole('button', { name: 'Share result' }));
    const box = (await within(log).findByLabelText('Your result, ready to paste')) as HTMLTextAreaElement;
    expect(box.value.split('\n')[0]).toBe('SignalCraft #1 · Par');
    fireEvent.click(within(log).getByRole('button', { name: 'Copy' }));
    expect(await within(log).findByText('Copied, paste it in the comments')).toBeTruthy();
    expect(rig.platform.copy).toHaveBeenCalledWith(box.value);
    expect(logged).toHaveBeenCalled();
  });

  it('AC-89, AC-90, AC-62, AC-78, AC-86: reveal confirms, resets on-day streak, shows solution on revisit and excludes stats', async () => {
    const rig = await createWiredRig();
    await rig.services.api.tutorialDone();

    // Solve puzzle #1 on Day 1 -> streak 1.
    await rig.services.api.solve({
      puzzle: 1,
      placements: [
        { row: 2, col: 1, part: 'splitter', orientation: 0 },
        { row: 5, col: 1, part: 'bend', orientation: 2 },
        { row: 5, col: 5, part: 'bend', orientation: 1 },
      ],
    });

    // Open puzzle #2 on Day 2, run once, reveal solution.
    rig.setNow(DAY_2);
    rig.viewAs({ ...ADA, postId: POST_2 });
    render(<GameApp services={rig.services} />);
    await panel();
    expect(screen.queryByRole('button', { name: 'Reveal solution' })).toBeNull();
    run();
    fireEvent.click(screen.getByRole('button', { name: 'Reveal solution' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toMatch(/streak resets to 0/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reveal solution' }));

    const log = await logRegion();
    expect(within(log).getByText('Revealed')).toBeTruthy();
    expect(within(log).getByText(/Streak reset to 0/)).toBeTruthy();
    expect(within(log).queryByRole('button', { name: 'Improve' })).toBeNull();
    expect(within(log).queryByRole('button', { name: /Share/ })).toBeNull();
    expect(await rig.store.stats(2, 4)).toEqual({ solvers: 0, atParPercent: null });

    // Reopening puzzle #2 keeps the Revealed end card and blocks saving a solve.
    cleanup();
    render(<GameApp services={rig.services} />);
    const revisited = await logRegion();
    expect(within(revisited).getByText('Revealed')).toBeTruthy();
    await expect(rig.services.api.solve({ puzzle: 2, placements: PUZZLE_2_SOLUTION })).rejects.toMatchObject({
      kind: 'rejected',
      code: 'revealed',
    });
  });

  it('AC-63, AC-64, AC-65, AC-66: logged-out solves stay local and share copy box omits streak', async () => {
    const rig = await createWiredRig({ startCtx: LOGGED_OUT });
    localStorage.setItem('signalcraft:v1:tutorial', '1');

    render(<GameApp services={rig.services} />);
    await panel();
    placeParForPuzzle1();
    run();
    const log = await logRegion();
    expect(within(log).getByText('Par')).toBeTruthy();
    expect(within(log).getByRole('button', { name: 'Log in to keep your streak' })).toBeTruthy();
    expect(rig.fetchSpy.mock.calls.some(([url]) => String(url) === '/api/solve')).toBe(false);
    expect(await rig.store.stats(1, 3)).toEqual({ solvers: 0, atParPercent: null });

    fireEvent.click(within(log).getByRole('button', { name: 'Share result' }));
    const box = (await within(log).findByLabelText('Your result, ready to paste')) as HTMLTextAreaElement;
    expect(box.value.split('\n')[1]).toBe('3 parts (Par 3)');
  });

  it('AC-73, AC-77: archive posts show the Archive label and leave streak unchanged', async () => {
    const rig = await createWiredRig({ startCtx: ADA, startTime: DAY_3 });
    await rig.services.api.tutorialDone();

    render(<GameApp services={rig.services} />);
    await panel();
    expect(document.querySelector('.archive-strip')?.textContent).toMatch(/Archive · No\.\s*1/);
    placeParForPuzzle1();
    run();
    const archiveLog = await logRegion();
    expect(within(archiveLog).getByText(/Archive puzzles never change your streak/)).toBeTruthy();
    expect((await rig.services.api.game()).player?.streak).toBe(0);
  });
});
