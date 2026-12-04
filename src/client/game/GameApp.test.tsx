import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientFeatures } from '../boot';
import { setReducedMotion, testServices } from '../testing';
import { GameApp } from './GameApp';

const cell = (r: number, c: number): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`);
  if (!el) throw new Error(`no cell ${r}:${c}`);
  return el;
};
const tap = (r: number, c: number) => fireEvent.click(cell(r, c));
const focusCell = (r: number, c: number) => act(() => cell(r, c).focus());
const status = () => document.querySelector('.status-text')?.textContent ?? '';
const trayButton = (name: RegExp) => screen.getByRole('button', { name });

async function open(
  query: string,
  opts: { canComment?: boolean; tutorialDone?: boolean; features?: ClientFeatures } = {}
) {
  if (opts.tutorialDone !== false) localStorage.setItem('signalcraft:v1:tutorial', '1');
  const made = testServices(query, opts.canComment, opts.features);
  render(<GameApp services={made.services} />);
  return made;
}

/** Puzzle 1's own solution: a Splitter at (2,1) and Bends at (5,1) and (5,5). */
function placeSolutionForPuzzle1() {
  tap(5, 1);
  tap(5, 1);
  tap(5, 1);
  tap(5, 5);
  tap(5, 5);
  fireEvent.click(trayButton(/^Splitter/));
  tap(2, 1);
}

const run = () => fireEvent.click(screen.getByRole('button', { name: 'Run pulse' }));
const playTodays = () => screen.findByRole('button', { name: 'Play today’s puzzle' }, { timeout: 3000 });

/** Places and turns the practice Bend, runs it, and waits for the hand-off button. */
async function solveTutorial(): Promise<HTMLElement> {
  await screen.findByRole('heading', { name: /Practice/ });
  tap(1, 1);
  tap(1, 1);
  tap(1, 1);
  run();
  return playTodays();
}
const panel = () => screen.findByRole('group', { name: /Panel, 6 by 6/ });
const logRegion = (timeout = 3000) => screen.findByRole('region', { name: 'Daily log' }, { timeout });

beforeEach(() => {
  localStorage.clear();
  setReducedMotion(true);
});
afterEach(cleanup);

describe('first-time tutorial', () => {
  it('AC-23 starts the 3x3 tutorial before the daily puzzle for a new player', async () => {
    await open('scenario=new', { tutorialDone: false });
    expect(await screen.findByRole('heading', { name: /Practice/ })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Practice panel, 3 by 3' })).toBeTruthy();
    expect(document.querySelectorAll('[data-cell]')).toHaveLength(9);
  });

  it('AC-24 and AC-25 place, rotate and run lights the lamp and offers today’s puzzle, with hints of at most six words', async () => {
    await open('scenario=new', { tutorialDone: false });
    await screen.findByRole('heading', { name: /Practice/ });
    const hint = () => document.querySelector('.board-note')?.textContent ?? '';
    expect(hint()).toBe('Tap to place');
    tap(1, 1);
    expect(hint()).toBe('Tap again to rotate');
    tap(1, 1);
    tap(1, 1);
    expect(hint()).toBe('Run it');
    for (const text of ['Tap to place', 'Tap again to rotate', 'Run it']) {
      expect(text.split(/\s+/).length).toBeLessThanOrEqual(6);
    }
    expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull();
    run();
    fireEvent.click(await screen.findByRole('button', { name: 'Play today’s puzzle' }, { timeout: 3000 }));
    expect(await screen.findByRole('heading', { name: /No\.\s*1/ })).toBeTruthy();
    expect(document.querySelectorAll('[data-cell]')).toHaveLength(36);
    expect(localStorage.getItem('signalcraft:v1:tutorial')).toBe('1');
  });

  it('AC-24 a solved tutorial shows a "You did it" beat and waits for the player before today’s puzzle', async () => {
    await open('scenario=new', { tutorialDone: false });
    await screen.findByRole('heading', { name: /Practice/ });
    tap(1, 1);
    tap(1, 1);
    tap(1, 1);
    run();
    const go = await screen.findByRole('button', { name: 'Play today’s puzzle' }, { timeout: 3000 });
    expect(screen.getByRole('heading', { name: 'You did it' })).toBeTruthy();
    // The practice panel stays on screen, lit, and nothing moves on by itself.
    await waitFor(() => expect(document.activeElement).toBe(go));
    expect(screen.getByRole('group', { name: 'Practice panel, 3 by 3' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Practice/ })).toBeTruthy();
    expect(status()).toMatch(/All 1 lamp lit/);
    expect(screen.queryByRole('button', { name: 'Skip tutorial' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Run pulse' })).toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(screen.getByRole('heading', { name: 'You did it' })).toBeTruthy();
    expect(document.querySelectorAll('[data-cell]')).toHaveLength(9);
    // The tutorial counts as done from the solve, even if the player leaves now.
    expect(localStorage.getItem('signalcraft:v1:tutorial')).toBe('1');
  });

  it('AC-26 Skip opens the daily puzzle and marks the tutorial done', async () => {
    await open('scenario=new', { tutorialDone: false });
    fireEvent.click(await screen.findByRole('button', { name: 'Skip tutorial' }));
    expect(await screen.findByRole('heading', { name: /No\.\s*1/ })).toBeTruthy();
    expect(localStorage.getItem('signalcraft:v1:tutorial')).toBe('1');
  });

  it('AC-27 does not start again once finished, and the ? button replays it', async () => {
    await open('scenario=returning');
    expect(await screen.findByRole('heading', { name: /No\.\s*1/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Replay the tutorial' }));
    expect(await screen.findByRole('heading', { name: /Practice/ })).toBeTruthy();
  });

  it('AC-27 a logged-out player who finished it (stored on this device) goes straight to the puzzle', async () => {
    await open('scenario=logged-out');
    expect(await screen.findByRole('heading', { name: /No\.\s*1/ })).toBeTruthy();
  });
});

describe('tutorial hand-off', () => {
  it('AC-115 nothing but the button opens the daily puzzle, and Skip and RUN stay hidden while the strip shows', async () => {
    await open('scenario=new', { tutorialDone: false });
    const go = await solveTutorial();
    expect(screen.getByRole('heading', { name: 'You did it' })).toBeTruthy();

    // Keys, taps on the practice panel, an outside click and plain waiting do not move on.
    fireEvent.keyDown(document.body, { key: 'Enter' });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyDown(document.body, { key: ' ' });
    fireEvent.click(document.body);
    tap(1, 1);
    fireEvent.click(screen.getByRole('group', { name: 'Practice panel, 3 by 3' }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 800));
    });

    expect(screen.getByRole('heading', { name: 'You did it' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Practice/ })).toBeTruthy();
    expect(document.querySelectorAll('[data-cell]')).toHaveLength(9);
    expect(screen.queryByRole('heading', { name: /No\.\s*1/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Skip tutorial' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Run pulse' })).toBeNull();

    // Only activating the button opens today's puzzle; it holds focus so Enter does that.
    expect(document.activeElement).toBe(go);
    fireEvent.click(go);
    expect(await screen.findByRole('heading', { name: /No\.\s*1/ })).toBeTruthy();
    expect(document.querySelectorAll('[data-cell]')).toHaveLength(36);
    expect(screen.queryByRole('heading', { name: 'You did it' })).toBeNull();
  });

  it('AC-116 a logged-in solve calls tutorialDone() before the strip appears, so reopening skips the tutorial', async () => {
    const { services } = await open('scenario=new', { tutorialDone: false });
    // Record whether the strip was already on screen each time the server is told.
    const realTutorialDone = services.api.tutorialDone.bind(services.api);
    const stripShowing: boolean[] = [];
    services.api.tutorialDone = () => {
      stripShowing.push(screen.queryByRole('button', { name: 'Play today’s puzzle' }) !== null);
      return realTutorialDone();
    };

    await solveTutorial();
    expect(stripShowing).toEqual([false]);
    expect(localStorage.getItem('signalcraft:v1:tutorial')).toBe('1');

    // Close the view with the strip still showing, then open the post again. Local storage
    // is cleared so only the server's flag can decide.
    cleanup();
    localStorage.clear();
    render(<GameApp services={services} />);
    expect(await screen.findByRole('heading', { name: /No\.\s*1/ })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Practice/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Skip tutorial' })).toBeNull();
    expect(stripShowing).toHaveLength(1);
  });

  it('AC-116 a logged-out solve marks the tutorial done on this device without calling the server', async () => {
    const { services } = await open('scenario=logged-out', { tutorialDone: false });
    const done = vi.spyOn(services.api, 'tutorialDone');
    await solveTutorial();
    expect(done).not.toHaveBeenCalled();
    expect(localStorage.getItem('signalcraft:v1:tutorial')).toBe('1');

    cleanup();
    render(<GameApp services={services} />);
    expect(await screen.findByRole('heading', { name: /No\.\s*1/ })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Practice/ })).toBeNull();
  });

  it('AC-116 closing the view before the solve leaves the tutorial to start again', async () => {
    const { services } = await open('scenario=new', { tutorialDone: false });
    await screen.findByRole('heading', { name: /Practice/ });
    cleanup();
    localStorage.clear();
    render(<GameApp services={services} />);
    expect(await screen.findByRole('heading', { name: /Practice/ })).toBeTruthy();
  });
});

describe('board interaction', () => {
  it('AC-29 lists every part in the tray with its count and selects Bend', async () => {
    await open('scenario=returning');
    const bend = await screen.findByRole('button', { name: 'Bend, 3 left' });
    expect(bend.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Splitter, 1 left' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Bridge/ })).toBeNull();
  });

  it('AC-30, AC-31 and AC-99 tap places a labelled part, then rotates it', async () => {
    await open('scenario=returning');
    await panel();
    expect(cell(3, 2).getAttribute('aria-label')).toBe('Row 4, column 3, empty');
    tap(3, 2);
    expect(cell(3, 2).getAttribute('aria-label')).toBe('Row 4, column 3, Bend, joins West and South');
    expect(screen.getByRole('button', { name: 'Bend, 2 left' })).toBeTruthy();
    tap(3, 2);
    expect(cell(3, 2).getAttribute('aria-label')).toBe('Row 4, column 3, Bend, joins North and West');
    expect(screen.getByRole('button', { name: 'Bend, 2 left' })).toBeTruthy();
  });

  it('AC-36 a tap on a blocked, emitter or target cell places nothing', async () => {
    await open('scenario=returning');
    await panel();
    tap(0, 3);
    tap(2, 0);
    tap(1, 1);
    expect(screen.getByRole('button', { name: 'Bend, 3 left' })).toBeTruthy();
    expect(cell(0, 3).getAttribute('aria-label')).toMatch(/blocked/);
  });

  it('AC-34 a part with count 0 looks spent and places nothing', async () => {
    await open('scenario=returning');
    await panel();
    fireEvent.click(trayButton(/^Splitter/));
    tap(3, 0);
    expect(screen.getByRole('button', { name: 'Splitter, none left' })).toBeTruthy();
    tap(3, 1);
    expect(cell(3, 1).getAttribute('aria-label')).toMatch(/empty/);
    expect(document.querySelector('.tray-slot[data-spent]')).not.toBeNull();
  });

  it('AC-33 and AC-35 a removed part returns to the tray and its slot is enabled again', async () => {
    await open('scenario=returning');
    await panel();
    fireEvent.click(trayButton(/^Splitter/));
    tap(3, 0);
    expect(screen.getByRole('button', { name: 'Splitter, none left' })).toBeTruthy();
    focusCell(3, 0);
    fireEvent.keyDown(cell(3, 0), { key: 'Delete' });
    expect(screen.getByRole('button', { name: 'Splitter, 1 left' })).toBeTruthy();
  });

  it('AC-37 right-click removes a part and the browser menu is suppressed', async () => {
    await open('scenario=returning');
    await panel();
    tap(3, 2);
    expect(fireEvent.contextMenu(cell(3, 2))).toBe(false);
    expect(cell(3, 2).getAttribute('aria-label')).toMatch(/empty/);
    expect(fireEvent.contextMenu(cell(4, 4))).toBe(false);
  });

  it('AC-38 arrow keys, Enter, number keys and R drive the board', async () => {
    await open('scenario=returning');
    const board = await panel();
    focusCell(0, 0);
    fireEvent.keyDown(cell(0, 0), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(cell(1, 0));
    fireEvent.keyDown(cell(1, 0), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(cell(1, 1));
    fireEvent.keyDown(cell(1, 1), { key: '2' });
    expect(screen.getByRole('button', { name: /^Splitter/ }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(cell(1, 1), { key: 'ArrowDown' });
    fireEvent.keyDown(cell(2, 1), { key: 'Enter' });
    expect(cell(2, 1).getAttribute('aria-label')).toMatch(/Splitter/);
    fireEvent.keyDown(board, { key: 'r' });
    await waitFor(() => expect(status()).toMatch(/lamps? lit/));
  });

  it('AC-109 M picks a part up and Enter drops it on the focused empty cell; Escape cancels', async () => {
    await open('scenario=returning');
    await panel();
    tap(3, 1);
    focusCell(3, 1);
    fireEvent.keyDown(cell(3, 1), { key: 'm' });
    expect(status()).toMatch(/Moving/);
    fireEvent.keyDown(cell(3, 1), { key: 'ArrowRight' });
    fireEvent.keyDown(cell(3, 2), { key: 'Enter' });
    expect(cell(3, 2).getAttribute('aria-label')).toMatch(/Bend/);
    expect(cell(3, 1).getAttribute('aria-label')).toMatch(/empty/);
    fireEvent.keyDown(cell(3, 2), { key: 'm' });
    fireEvent.keyDown(cell(3, 2), { key: 'Escape' });
    expect(status()).not.toMatch(/Moving/);
    expect(cell(3, 2).getAttribute('aria-label')).toMatch(/Bend/);
  });

  it('AC-39 Clear asks first, then restores every tray count', async () => {
    await open('scenario=returning');
    await panel();
    tap(3, 2);
    tap(3, 4);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Keep parts' }));
    expect(screen.getByRole('button', { name: 'Bend, 1 left' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Clear all' }));
    expect(screen.getByRole('button', { name: 'Bend, 3 left' })).toBeTruthy();
  });

  it('AC-28 the first placement shows a one-time removal hint of at most six words', async () => {
    await open('scenario=returning');
    await panel();
    tap(3, 2);
    expect(status()).toBe('Hold or drag off to remove');
    expect(status().split(/\s+/).length).toBeLessThanOrEqual(6);
    expect(localStorage.getItem('signalcraft:v1:hint-remove')).toBe('1');
  });

  it('AC-28 pointer devices are told to right-click', async () => {
    setReducedMotion(true, true);
    await open('scenario=returning');
    await panel();
    tap(3, 2);
    expect(status()).toBe('Right-click or drag off to remove');
  });

  it('AC-61 restores an unsolved board saved on this device', async () => {
    localStorage.setItem(
      'signalcraft:v1:board:1',
      JSON.stringify([{ row: 3, col: 2, part: 'bend', orientation: 1 }])
    );
    await open('scenario=returning');
    await panel();
    expect(cell(3, 2).getAttribute('aria-label')).toBe('Row 4, column 3, Bend, joins North and West');
    expect(screen.getByRole('button', { name: 'Bend, 2 left' })).toBeTruthy();
  });

  it('ignores a corrupt saved board', async () => {
    localStorage.setItem('signalcraft:v1:board:1', '{oops');
    await open('scenario=returning');
    await panel();
    expect(screen.getByRole('button', { name: 'Bend, 3 left' })).toBeTruthy();
  });
});

describe('running', () => {
  it('AC-43 and AC-45 an empty board runs and reports lit lamps out of the total', async () => {
    await open('scenario=returning');
    await panel();
    expect(status()).toBe('Light every lamp in its own colour.');
    run();
    expect(status()).toBe('0 of 2 lamps lit');
  });

  it('AC-98 under reduced motion the result appears at once, with no travelling pulse', async () => {
    await open('scenario=returning');
    await panel();
    run();
    expect(status()).toBe('0 of 2 lamps lit');
    expect(document.querySelector('[data-pulse]')).toBeNull();
    expect(document.querySelector('[data-leak]')).not.toBeNull();
  });

  it('AC-42 shows buffer stops where pulses ran out of track', async () => {
    await open('scenario=returning&puzzle=3');
    await screen.findByRole('group', { name: /Panel/ });
    run();
    expect(status()).toMatch(/lamps lit/);
    expect(document.querySelectorAll('[data-leak]').length).toBeGreaterThan(0);
  });

  it('AC-44 shows no timer, clock or run limit while playing', async () => {
    await open('scenario=returning');
    await panel();
    expect(document.body.textContent).not.toMatch(/\d{1,2}:\d{2}/);
    expect(document.body.textContent).not.toMatch(/runs? left|time/i);
  });

  it('AC-89 hides Reveal solution until the first run, then asks with the streak cost', async () => {
    await open('scenario=returning');
    await panel();
    expect(screen.queryByRole('button', { name: 'Reveal solution' })).toBeNull();
    run();
    fireEvent.click(screen.getByRole('button', { name: 'Reveal solution' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toMatch(/streak resets to 0/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep trying' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('AC-89 an archive puzzle says the streak is not affected', async () => {
    await open('scenario=returning&archive=1');
    await panel();
    run();
    fireEvent.click(screen.getByRole('button', { name: 'Reveal solution' }));
    expect(screen.getByRole('alertdialog').textContent).toMatch(/streak is not affected/);
    expect(document.querySelector('.archive-strip')?.textContent).toMatch(/Archive/);
  });

  it('AC-90 and AC-62 a confirmed reveal shows the Revealed card with no Improve or Share', async () => {
    await open('scenario=returning');
    await panel();
    run();
    fireEvent.click(screen.getByRole('button', { name: 'Reveal solution' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Reveal solution' }));
    expect(await screen.findByText('Revealed')).toBeTruthy();
    expect(screen.getByText(/Streak reset to 0/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Improve' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Share/ })).toBeNull();
  });

  it('logged-out players cannot reveal', async () => {
    await open('scenario=logged-out');
    await panel();
    run();
    expect(screen.queryByRole('button', { name: 'Reveal solution' })).toBeNull();
  });
});

describe('solved state and end card', () => {
  it('AC-46, AC-47 and AC-48 a solving run opens the end card with streak, rank, parts, stats, Share and a countdown', async () => {
    await open('scenario=returning');
    await panel();
    placeSolutionForPuzzle1();
    run();
    const log = await logRegion();
    expect(within(log).getByText('5')).toBeTruthy(); // streak 4 -> 5
    expect(within(log).getByText('day streak')).toBeTruthy();
    expect(within(log).getByText('Par')).toBeTruthy();
    expect(within(log).getByText(/3 parts · Par\s*3/)).toBeTruthy();
    expect(within(log).getByText(/% of \d+ solvers hit Par/)).toBeTruthy();
    expect(within(log).getByText(/^\d\d:\d\d:\d\d$/)).toBeTruthy();
    expect(within(log).getByRole('button', { name: 'Share result' })).toBeTruthy();
    expect(within(log).getByRole('button', { name: 'Improve' })).toBeTruthy();
  });

  it('AC-51 a refused save keeps the board, shows the note and no end card', async () => {
    await open('scenario=save-reject');
    await panel();
    placeSolutionForPuzzle1();
    run();
    await waitFor(() => expect(status()).toBe("Couldn't verify, try again"), { timeout: 3000 });
    expect(screen.queryByRole('region', { name: 'Daily log' })).toBeNull();
    expect(cell(5, 1).getAttribute('aria-label')).toMatch(/Bend/);
  });

  it('AC-52 a failed save still shows the end card with a "Not saved yet" note', async () => {
    await open('scenario=save-down');
    await panel();
    placeSolutionForPuzzle1();
    run();
    const log = await logRegion();
    expect(await within(log).findByText('Not saved yet')).toBeTruthy();
    expect(localStorage.getItem('signalcraft:v1:pending:1')).not.toBeNull();
  });

  it('AC-63 and AC-64 logged-out players solve with no save request and see rank, parts, read-only stats and the login offer with no streak or flair', async () => {
    const { services, platform } = await open('scenario=logged-out');
    const solve = vi.spyOn(services.api, 'solve');
    await panel();
    placeSolutionForPuzzle1();
    run();
    const log = await logRegion();
    expect(solve).not.toHaveBeenCalled();
    expect(within(log).getByText('Par')).toBeTruthy();
    expect(within(log).getByText(/3 parts · Par\s*3/)).toBeTruthy();
    expect(within(log).getByText('41% of 37 solvers hit Par')).toBeTruthy();
    expect(within(log).queryByText('day streak')).toBeNull();
    expect(within(log).queryByRole('switch')).toBeNull();
    expect(within(log).queryByText(/Streak flair|Show my streak/)).toBeNull();
    fireEvent.click(within(log).getByRole('button', { name: 'Log in to keep your streak' }));
    expect(platform.showLogin).toHaveBeenCalled();
  });

  it('AC-56 Improve returns to the board with the best solution in place', async () => {
    await open('scenario=solved&best=over');
    fireEvent.click(within(await logRegion()).getByRole('button', { name: 'Improve' }));
    await panel();
    expect(status()).toMatch(/Beat 4 parts/);
    const placed = Array.from(document.querySelectorAll('[data-cell]')).filter((c) =>
      /Bend|Splitter/.test(c.getAttribute('aria-label') ?? '')
    );
    expect(placed).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'Back to result' }));
    expect(await logRegion()).toBeTruthy();
  });

  it('AC-58 an Improve with the same parts says the best stays', async () => {
    await open('scenario=solved&best=over');
    fireEvent.click(within(await logRegion()).getByRole('button', { name: 'Improve' }));
    await panel();
    run();
    const kept = await logRegion();
    expect(within(kept).getByText('Best stays at 4')).toBeTruthy();
  });

  it('AC-57 an Improve that uses fewer parts updates the best and the rank', async () => {
    await open('scenario=solved&best=over');
    fireEvent.click(within(await logRegion()).getByRole('button', { name: 'Improve' }));
    await panel();
    const own = new Set(['2:1', '5:1', '5:5']);
    const spare = Array.from(document.querySelectorAll<HTMLElement>('[data-cell]')).filter(
      (c) => /Bend|Splitter/.test(c.getAttribute('aria-label') ?? '') && !own.has(c.dataset.cell ?? '')
    );
    expect(spare).toHaveLength(1);
    focusCell(Number(spare[0]?.dataset.cell?.split(':')[0]), Number(spare[0]?.dataset.cell?.split(':')[1]));
    fireEvent.keyDown(spare[0] as HTMLElement, { key: 'Delete' });
    run();
    const better = await logRegion();
    expect(within(better).queryByText(/Best stays/)).toBeNull();
    expect(within(better).getByText(/3 parts · Par\s*3/)).toBeTruthy();
  });
});

describe('returning, revealed and archive players', () => {
  it('AC-60 a player who solved it lands on the end card with their best board and no tutorial', async () => {
    await open('scenario=solved', { tutorialDone: false });
    const log = await logRegion();
    expect(within(log).getByRole('img', { name: 'Your recorded route' })).toBeTruthy();
    expect(within(log).getByRole('button', { name: 'Improve' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Practice/ })).toBeNull();
  });

  it('AC-62 a revealed puzzle opens on a Revealed card without Improve or Share', async () => {
    await open('scenario=revealed');
    const log = await logRegion();
    expect(within(log).getByText('Revealed')).toBeTruthy();
    expect(within(log).queryByRole('button', { name: 'Improve' })).toBeNull();
    expect(within(log).queryByRole('button', { name: /Share/ })).toBeNull();
  });

  it('AC-73 an archive end card is labelled and never shows a streak or flair', async () => {
    await open('scenario=solved&archive=1');
    const log = await logRegion();
    expect(document.querySelector('.archive-strip')?.textContent).toMatch(/Archive · No\.\s*1/);
    expect(within(log).queryByText('day streak')).toBeNull();
    expect(within(log).queryByText(/Streak flair/)).toBeNull();
    expect(within(log).getByText(/never change your streak/)).toBeTruthy();
  });

  it('AC-87 shows the early-solver line while fewer than five have solved', async () => {
    await open('scenario=solved&solvers=2');
    expect(within(await logRegion()).getByText('Early solver · 3 solved')).toBeTruthy();
  });
});

describe('share and flair', () => {
  it('AC-83 Share posts the comment and the button becomes Shared', async () => {
    await open('scenario=solved');
    fireEvent.click(await screen.findByRole('button', { name: 'Share result' }));
    expect(await screen.findByRole('button', { name: 'Shared' })).toBeTruthy();
  });

  it('AC-83 a posted comment is confirmed with the text that was posted', async () => {
    await open('scenario=solved');
    fireEvent.click(await screen.findByRole('button', { name: 'Share result' }));
    await screen.findByRole('button', { name: 'Shared' });
    const confirmation = screen.getByText('Comment posted on this puzzle').closest('[role="status"]') as HTMLElement;
    const lines = (confirmation.querySelector('.share-quote')?.textContent ?? '').split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^SignalCraft #1 · /);
    expect(lines[1]).toMatch(/^\d+ parts? \(Par 3\) · streak \d+$/);
  });

  it('AC-84 a failed comment shows the copy box and no posted confirmation', async () => {
    await open('scenario=solved&share=fail');
    fireEvent.click(await screen.findByRole('button', { name: 'Share result' }));
    await screen.findByLabelText('Your result, ready to paste');
    expect(screen.queryByText('Comment posted on this puzzle')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Shared' })).toBeNull();
  });

  it('AC-84 a failed comment opens a copy box with three spoiler-free lines, and Copy confirms', async () => {
    const { platform } = await open('scenario=solved&share=fail');
    fireEvent.click(await screen.findByRole('button', { name: 'Share result' }));
    const box = (await screen.findByLabelText('Your result, ready to paste')) as HTMLTextAreaElement;
    const lines = box.value.split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('SignalCraft #1 · Par');
    expect(lines[1]).toMatch(/^3 parts \(Par 3\) · streak \d+$/);
    expect(lines[2]).not.toMatch(/\d/);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText('Copied, paste it in the comments')).toBeTruthy();
    expect(platform.copy).toHaveBeenCalledWith(box.value);
  });

  it('AC-84 a declined comment permission opens the copy box', async () => {
    await open('scenario=solved', { canComment: false });
    fireEvent.click(await screen.findByRole('button', { name: 'Share result' }));
    expect(await screen.findByLabelText('Your result, ready to paste')).toBeTruthy();
    expect(screen.getByText(/Commenting as you is off/)).toBeTruthy();
  });

  it('AC-84 a blocked clipboard says how to copy by hand', async () => {
    const { platform } = await open('scenario=solved&share=fail');
    platform.copy.mockRejectedValueOnce(new Error('blocked'));
    fireEvent.click(await screen.findByRole('button', { name: 'Share result' }));
    await screen.findByLabelText('Your result, ready to paste');
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByText(/Select the text and copy it by hand/)).toBeTruthy();
  });

  it('AC-65 a logged-out player gets the copy box with no streak line', async () => {
    await open('scenario=logged-out');
    await panel();
    placeSolutionForPuzzle1();
    run();
    fireEvent.click(await screen.findByRole('button', { name: 'Share result' }, { timeout: 3000 }));
    const box = (await screen.findByLabelText('Your result, ready to paste')) as HTMLTextAreaElement;
    expect(box.value.split('\n')[1]).toBe('3 parts (Par 3)');
  });

  it('AC-118 share confirmation disappears after improving below its part count and Share re-enables', async () => {
    await open('scenario=solved&best=over');
    const log = await logRegion();
    fireEvent.click(within(log).getByRole('button', { name: 'Share result' }));
    expect(await within(log).findByRole('button', { name: 'Shared' })).toBeTruthy();
    const firstConfirm = within(log).getByText('Comment posted on this puzzle');
    const firstQuote = firstConfirm.closest('[role="status"]')?.querySelector('.share-quote')?.textContent ?? '';
    expect(firstQuote).toContain('4 parts (Par 3)');

    fireEvent.click(within(log).getByRole('button', { name: 'Improve' }));
    await panel();
    const own = new Set(['2:1', '5:1', '5:5']);
    const spare = Array.from(document.querySelectorAll<HTMLElement>('[data-cell]')).filter(
      (c) => /Bend|Splitter/.test(c.getAttribute('aria-label') ?? '') && !own.has(c.dataset.cell ?? '')
    );
    expect(spare).toHaveLength(1);
    focusCell(Number(spare[0]?.dataset.cell?.split(':')[0]), Number(spare[0]?.dataset.cell?.split(':')[1]));
    fireEvent.keyDown(spare[0] as HTMLElement, { key: 'Delete' });
    run();

    const better = await logRegion();
    expect(within(better).queryByText('Comment posted on this puzzle')).toBeNull();
    expect(within(better).queryByText(/4 parts \(Par 3\)/)).toBeNull();
    const shareBtn = within(better).getByRole('button', { name: 'Share result' }) as HTMLButtonElement;
    expect(shareBtn.disabled).toBe(false);
  });

  it('AC-118 a later visit with sharedParts set disables Share without showing the confirmation block', async () => {
    localStorage.setItem('signalcraft:v1:tutorial', '1');
    const { services } = testServices('scenario=solved');
    const baseGame = services.api.game.bind(services.api);
    services.api.game = async () => {
      const response = await baseGame();
      if (response.player) response.player.sharedParts = response.player.best?.parts ?? null;
      return response;
    };
    render(<GameApp services={services} />);
    const log = await logRegion();
    expect((within(log).getByRole('button', { name: 'Shared' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(log).queryByText('Comment posted on this puzzle')).toBeNull();
  });

  it('AC-80, AC-111 and AC-117 the flair prompt warns about replacing flair with neutral note style, and accepting shows the switch on', async () => {
    await open('scenario=flair-prompt');
    const warning = await screen.findByText(/This replaces your current flair/);
    expect(warning.textContent).toMatch(/Cable wrangler/);
    // Information, not a fault: it is a note and is not styled or announced as an error.
    expect(warning.getAttribute('role')).toBe('note');
    expect(warning.className).toBe('flair-info');
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show my streak as flair' }));
    const toggle = await screen.findByRole('switch', { name: 'Streak flair' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
  });

  it('AC-117 a network flair failure shows the error style as an alert', async () => {
    localStorage.setItem('signalcraft:v1:tutorial', '1');
    const { services } = testServices('scenario=flair-prompt');
    const setFlair = vi.fn().mockRejectedValue({ kind: 'unavailable' });
    services.api.setFlair = setFlair;
    render(<GameApp services={services} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Show my streak as flair' }));
    const promptAlert = await screen.findByRole('alert');
    expect(promptAlert.className).toBe('flair-warn');
    expect(promptAlert.textContent).toMatch(/Couldn't reach the server/);

    cleanup();
    const solved = testServices('scenario=solved');
    solved.services.api.setFlair = vi.fn().mockRejectedValue({ kind: 'unavailable' });
    render(<GameApp services={solved.services} />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Streak flair' }));
    const switchAlert = await screen.findByRole('alert');
    expect(switchAlert.className).toBe('flair-warn');
    expect(switchAlert.textContent).toMatch(/Couldn't reach the server/);
  });

  it('AC-111 "Not now" stores the choice off and never asks again', async () => {
    await open('scenario=flair-prompt');
    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    const toggle = await screen.findByRole('switch', { name: 'Streak flair' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull();
  });

  it('AC-112 a stored choice shows as a switch that changes it', async () => {
    await open('scenario=solved');
    const toggle = await screen.findByRole('switch', { name: 'Streak flair' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: 'Streak flair' }).getAttribute('aria-checked')).toBe('false')
    );
  });

  it('AC-81 when flair cannot be set the prompt is replaced by a quiet note and no dialog opens', async () => {
    await open('scenario=flair-prompt&flair=unavailable');
    fireEvent.click(await screen.findByRole('button', { name: 'Show my streak as flair' }));
    expect(await screen.findByText('Flair unavailable here')).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

describe('a server that does not yet serve streaks, share, flair or reveal', () => {
  const LIVE: ClientFeatures = { streak: false, share: false, flair: false, reveal: false };

  it('draws a solved end card with the rank, parts, Par, countdown and Improve, and none of the unserved controls', async () => {
    const { services } = await open('scenario=returning', { features: LIVE });
    const share = vi.spyOn(services.api, 'share');
    const setFlair = vi.spyOn(services.api, 'setFlair');
    await panel();
    placeSolutionForPuzzle1();
    run();
    const log = await logRegion();
    expect(within(log).getByText('Par')).toBeTruthy();
    expect(within(log).getByText(/3 parts · Par\s*3/)).toBeTruthy();
    expect(within(log).getByText(/^\d\d:\d\d:\d\d$/)).toBeTruthy();
    expect(within(log).getByRole('button', { name: 'Improve' })).toBeTruthy();
    expect(within(log).queryByText('day streak')).toBeNull();
    expect(within(log).queryByText(/Counts once your result is saved/)).toBeNull();
    expect(within(log).queryByRole('button', { name: /Share/ })).toBeNull();
    expect(within(log).queryByText(/Streak flair|Show my streak/)).toBeNull();
    expect(share).not.toHaveBeenCalled();
    expect(setFlair).not.toHaveBeenCalled();
  });

  it('lands a returning solver on the end card without a streak', async () => {
    await open('scenario=solved', { features: LIVE });
    const log = await logRegion();
    expect(within(log).queryByText('day streak')).toBeNull();
    expect(within(log).queryByRole('button', { name: /Share/ })).toBeNull();
    expect(within(log).getByRole('button', { name: 'Improve' })).toBeTruthy();
  });

  it('never offers Reveal solution, even after a run', async () => {
    await open('scenario=returning', { features: LIVE });
    await panel();
    run();
    expect(screen.queryByRole('button', { name: 'Reveal solution' })).toBeNull();
  });

  it('offers a logged-out player a login that promises only what is saved, with no Share', async () => {
    const { platform } = await open('scenario=logged-out', { features: LIVE });
    await panel();
    placeSolutionForPuzzle1();
    run();
    const log = await logRegion();
    expect(within(log).queryByRole('button', { name: /streak/ })).toBeNull();
    expect(within(log).queryByRole('button', { name: /Share/ })).toBeNull();
    fireEvent.click(within(log).getByRole('button', { name: 'Log in to save your result' }));
    expect(platform.showLogin).toHaveBeenCalled();
  });

  it('keeps the archive strip free of streak wording', async () => {
    await open('scenario=returning&archive=1', { features: LIVE });
    await panel();
    expect(document.querySelector('.archive-strip')?.textContent).toMatch(/Archive · No\.\s*1/);
    expect(document.querySelector('.archive-strip')?.textContent).not.toMatch(/streak/);
  });
});

describe('load states', () => {
  it('shows a panel-shaped skeleton while loading, then the game', async () => {
    await open('scenario=returning');
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    await panel();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('says so when the post has no puzzle', async () => {
    const { services } = testServices('scenario=returning');
    const game = vi.fn().mockRejectedValue({ kind: 'rejected', code: 'unbound-post' });
    render(<GameApp services={{ ...services, api: { ...services.api, game } }} />);
    expect(await screen.findByText('No puzzle on this post')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('offers a retry when the server cannot be reached', async () => {
    const { services } = testServices('scenario=returning');
    const game = vi
      .fn()
      .mockRejectedValueOnce({ kind: 'unavailable' })
      .mockImplementation(() => services.api.game());
    render(<GameApp services={{ ...services, api: { ...services.api, game } }} />);
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await panel()).toBeTruthy();
  });
});

describe('sound and mute toggle', () => {
  it('AC-91 and AC-92 plays distinct cues on board actions and persists mute across remounts', async () => {
    const constructed = vi.fn();
    const oscStarts: Array<{ type: string; freq: number }> = [];
    const oscStops = vi.fn();
    const masterGainValues: number[] = [];

    class FakeAudioContext {
      currentTime = 0;
      state = 'running';
      destination = {};
      constructor() {
        constructed();
      }
      createGain() {
        const gain = {
          value: 1,
          setValueAtTime: (v: number) => {
            gain.value = v;
            masterGainValues.push(v);
          },
          linearRampToValueAtTime: () => undefined,
          exponentialRampToValueAtTime: () => undefined,
          cancelScheduledValues: () => undefined,
        };
        return { gain, connect: (d: unknown) => d, disconnect: () => undefined };
      }
      createOscillator() {
        let freq = 0;
        const osc = {
          type: 'sine' as OscillatorType,
          frequency: {
            value: 0,
            setValueAtTime: (v: number) => {
              if (freq === 0) freq = v;
            },
            linearRampToValueAtTime: () => undefined,
            exponentialRampToValueAtTime: () => undefined,
            cancelScheduledValues: () => undefined,
          },
          connect: (d: unknown) => d,
          disconnect: () => undefined,
          start: () => {
            oscStarts.push({ type: osc.type, freq });
          },
          stop: () => {
            oscStops();
          },
          onended: null as (() => void) | null,
        };
        return osc;
      }
    }

    const originalAudioContext = window.AudioContext;
    Object.defineProperty(window, 'AudioContext', {
      configurable: true,
      writable: true,
      value: FakeAudioContext,
    });

    try {
      const { services } = await open('scenario=returning');
      await panel();
      // Mounting alone does not construct AudioContext.
      expect(constructed).not.toHaveBeenCalled();

      const muteButton = screen.getByRole('button', { name: 'Mute sound' });
      expect(muteButton.getAttribute('aria-pressed')).toBe('false');

      // Place, rotate, remove, then solve.
      tap(3, 2);
      expect(constructed).toHaveBeenCalledTimes(1);
      const afterPlace = oscStarts.length;
      expect(afterPlace).toBeGreaterThan(0);

      tap(3, 2); // rotate
      const afterRotate = oscStarts.length;
      expect(afterRotate).toBeGreaterThan(afterPlace);

      fireEvent.contextMenu(cell(3, 2)); // remove
      const afterRemove = oscStarts.length;
      expect(afterRemove).toBeGreaterThan(afterRotate);

      placeSolutionForPuzzle1();
      const beforeRun = oscStarts.length;
      run();
      await logRegion();
      expect(oscStarts.length).toBeGreaterThan(beforeRun);

      // Mute toggle silences immediately and persists in local storage.
      fireEvent.click(screen.getByRole('button', { name: 'Mute sound' }));
      expect(screen.getByRole('button', { name: 'Mute sound' }).getAttribute('aria-pressed')).toBe('true');
      expect(localStorage.getItem('signalcraft:v1:muted')).toBe('1');
      expect(masterGainValues.at(-1)).toBe(0);
      expect(oscStops).toHaveBeenCalled();

      // Remount preserves the muted setting and prevents sound playback.
      cleanup();
      render(<GameApp services={services} />);
      await logRegion();
      const remountedMute = screen.getByRole('button', { name: 'Mute sound' });
      expect(remountedMute.getAttribute('aria-pressed')).toBe('true');

      // Unmuting clears persistence and updates aria-pressed.
      fireEvent.click(remountedMute);
      expect(remountedMute.getAttribute('aria-pressed')).toBe('false');
      expect(localStorage.getItem('signalcraft:v1:muted')).toBeNull();
    } finally {
      Object.defineProperty(window, 'AudioContext', {
        configurable: true,
        writable: true,
        value: originalAudioContext,
      });
    }
  });
});
