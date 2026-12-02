import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPuzzle } from '../../shared/puzzles/library';
import type { LibraryPuzzle } from '../../shared/puzzles/library';
import { AuthorApp } from './AuthorApp';
import type { SaveFn } from './AuthorApp';
import { AUTHOR_SENTINEL } from './model';

/** The play board's cells; the layout editor's cells use `data-edit-cell`. */
const boardCell = (r: number, c: number): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`);
  if (!el) throw new Error(`no board cell ${r}:${c}`);
  return el;
};
const editCell = (r: number, c: number): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`[data-edit-cell="${r}:${c}"]`);
  if (!el) throw new Error(`no layout cell ${r}:${c}`);
  return el;
};
const tap = (r: number, c: number) => fireEvent.click(boardCell(r, c));

const numberField = () => screen.getByLabelText('Puzzle number') as HTMLInputElement;
const saveButton = () => screen.getByRole('button', { name: /^Save puzzle/ }) as HTMLButtonElement;
const par = () => screen.getByTestId('par').textContent ?? '';
const jsonText = () => (screen.getByLabelText('Puzzle JSON') as HTMLTextAreaElement).value;

function loadPuzzle(n: number) {
  fireEvent.change(numberField(), { target: { value: String(n) } });
  fireEvent.click(screen.getByRole('button', { name: 'Load saved puzzle' }));
}

/** Puzzle 1's own solution: Bends at (5,1) and (5,5) and a Splitter at (2,1). */
function placeSolutionForPuzzle1() {
  tap(5, 1);
  tap(5, 1);
  tap(5, 1);
  tap(5, 5);
  tap(5, 5);
  fireEvent.click(screen.getByRole('button', { name: /^Splitter/ }));
  tap(2, 1);
}

function setReducedMotion(reduced: boolean) {
  window.matchMedia = ((media: string) => ({
    matches: media.includes('reduce') ? reduced : false,
    media,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
    onchange: null,
  })) as unknown as typeof window.matchMedia;
}

let save: ReturnType<typeof vi.fn<SaveFn>>;

beforeEach(() => {
  setReducedMotion(true);
  save = vi.fn<SaveFn>(() => Promise.resolve({ kind: 'saved', file: '006.json' }));
});
afterEach(cleanup);

describe('authoring page', () => {
  it('AC-110 carries the authoring sentinel so a production build can be checked for it', () => {
    render(<AuthorApp save={save} />);
    expect(document.querySelector(`[data-tool="${AUTHOR_SENTINEL}"]`)).not.toBeNull();
  });

  it('AC-110 opens puzzle 1, places its solution, runs it and shows the computed Par', async () => {
    render(<AuthorApp save={save} />);
    loadPuzzle(1);
    const expected = (getPuzzle(1) as LibraryPuzzle).par;
    expect(par()).toBe(`Par ${expected}`);

    fireEvent.click(screen.getByRole('button', { name: 'Clear parts' }));
    expect(par()).toBe('Par –');

    placeSolutionForPuzzle1();
    expect(par()).toBe(`Par ${expected}`);

    fireEvent.click(screen.getByRole('button', { name: 'Run pulse' }));
    await waitFor(() => expect(document.querySelector('.status-text')?.textContent).toMatch(/All 2 lamps lit · 3 parts/));
    expect(saveButton().disabled).toBe(false);
  });

  it('AC-110 disables Save while the draft has problems and lists them', () => {
    render(<AuthorApp save={save} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start blank puzzle' }));
    expect(saveButton().disabled).toBe(true);
    const list = screen.getByRole('list', { name: 'Problems' });
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(0);

    fireEvent.click(saveButton());
    expect(save).not.toHaveBeenCalled();
  });

  it('AC-110 disables Save for a puzzle number that is not a positive integer', () => {
    render(<AuthorApp save={save} />);
    loadPuzzle(1);
    expect(saveButton().disabled).toBe(false);
    fireEvent.change(numberField(), { target: { value: 'abc' } });
    expect(saveButton().disabled).toBe(true);
    fireEvent.change(numberField(), { target: { value: '0' } });
    expect(saveButton().disabled).toBe(true);
    fireEvent.change(numberField(), { target: { value: '5000' } });
    expect(saveButton().disabled).toBe(true);
  });

  it('AC-110 says when no saved puzzle has the number asked for and leaves the draft alone', () => {
    render(<AuthorApp save={save} />);
    loadPuzzle(1);
    loadPuzzle(99);
    expect(screen.getByRole('status', { name: 'Load result' }).textContent).toMatch(/No saved puzzle 99/);
    expect(par()).toBe('Par 3');
  });

  it('AC-17 shows the puzzle date, its weekday and the difficulty that weekday expects', () => {
    render(<AuthorApp save={save} />);
    loadPuzzle(1);
    const when = screen.getByTestId('schedule').textContent ?? '';
    expect(when).toContain('2026-12-08');
    expect(when).toContain('Tuesday');
    expect(when).toMatch(/difficulty 1/);

    fireEvent.change(numberField(), { target: { value: '6' } }); // a Sunday
    const sunday = screen.getByTestId('schedule').textContent ?? '';
    expect(sunday).toContain('Sunday');
    expect(sunday).toMatch(/difficulty 3/);
    // Puzzle 1 is difficulty 1, so filing it as a Sunday puzzle is a problem to fix.
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Use difficulty 3' }));
    expect(saveButton().disabled).toBe(false);
  });

  it('cycles a layout cell through . # a c A C when tapped', () => {
    render(<AuthorApp save={save} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start blank puzzle' }));
    const first = () => (JSON.parse(jsonText()) as LibraryPuzzle).rows[0]?.[0];
    expect(first()).toBe('.');
    const seen: (string | undefined)[] = [];
    for (let i = 0; i < 6; i++) {
      fireEvent.click(editCell(0, 0));
      seen.push(first());
    }
    expect(seen).toEqual(['#', 'a', 'c', 'A', 'C', '.']);
  });

  it('flags an emitter that is not on a non-corner edge cell as a problem', () => {
    render(<AuthorApp save={save} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start blank puzzle' }));
    fireEvent.click(editCell(2, 2));
    fireEvent.click(editCell(2, 2));
    expect(editCell(2, 2).getAttribute('data-misplaced')).toBe('true');
    // The board cannot be played until every emitter is on a legal cell, and says so.
    expect(screen.getByTestId('board-blocked').textContent).toMatch(/emitter/i);
    expect(screen.queryByRole('group', { name: /Solution board/ })).toBeNull();
  });

  it('removes placed parts that no longer fit when the tray or the layout changes', () => {
    render(<AuthorApp save={save} />);
    loadPuzzle(1);
    expect(par()).toBe('Par 3');
    fireEvent.change(screen.getByLabelText('Splitter in tray'), { target: { value: '0' } });
    expect(par()).toBe('Par –');
    expect(boardCell(2, 1).getAttribute('aria-label')).toMatch(/empty/);

    fireEvent.change(screen.getByLabelText('Splitter in tray'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: /^Splitter/ }));
    tap(2, 1);
    expect(par()).toBe('Par 3');
    // Blocking the cell under the bend at (5,1) takes that bend off the board.
    fireEvent.click(editCell(5, 1));
    expect(par()).toBe('Par –');
  });

  it('AC-110 saves a publishable puzzle in the library schema and says where it went', async () => {
    render(<AuthorApp save={save} />);
    loadPuzzle(1);
    fireEvent.change(numberField(), { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use difficulty 3' }));
    fireEvent.click(saveButton());
    await waitFor(() => expect(screen.getByRole('status', { name: 'Save result' }).textContent).toMatch(/006\.json/));
    expect(save).toHaveBeenCalledTimes(1);
    const [sent, overwrite] = save.mock.calls[0] as [LibraryPuzzle, boolean];
    expect(overwrite).toBe(false);
    expect(sent).toMatchObject({ number: 6, difficulty: 3, par: 3, tray: { bend: 3, splitter: 1 } });
    expect(sent.rows).toEqual((getPuzzle(1) as LibraryPuzzle).rows);
    expect(sent.solution).toHaveLength(3);
  });

  it('AC-110 offers an explicit overwrite when the file already exists', async () => {
    save.mockResolvedValueOnce({ kind: 'exists', message: '001.json already exists; save with overwrite to replace it' });
    render(<AuthorApp save={save} />);
    loadPuzzle(1);
    fireEvent.click(saveButton());
    const overwrite = await screen.findByRole('button', { name: 'Overwrite 001.json' });
    expect(screen.getByRole('status', { name: 'Save result' }).textContent).toMatch(/already exists/);
    fireEvent.click(overwrite);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]?.[1]).toBe(true);
    await screen.findByText(/Saved 006\.json/);
  });

  it('AC-110 shows the problems the dev server refuses a save for, and keeps the draft', async () => {
    save.mockResolvedValueOnce({
      kind: 'refused',
      problems: [{ code: 'par', message: 'par must equal the solution length' }],
    });
    render(<AuthorApp save={save} />);
    loadPuzzle(1);
    fireEvent.click(saveButton());
    await screen.findByText(/par must equal the solution length/);
    expect(par()).toBe('Par 3');
  });

  it('shows a failed save, with the cause, and leaves Copy JSON available', async () => {
    save.mockResolvedValueOnce({ kind: 'error', message: 'Could not reach the dev server: offline' });
    render(<AuthorApp save={save} />);
    loadPuzzle(1);
    fireEvent.click(saveButton());
    await screen.findByText(/Could not reach the dev server: offline/);
    expect((screen.getByRole('button', { name: 'Copy JSON' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('copies the puzzle as JSON in the data file format', async () => {
    const copy = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    render(<AuthorApp save={save} copy={copy} />);
    loadPuzzle(1);
    fireEvent.click(screen.getByRole('button', { name: 'Copy JSON' }));
    await waitFor(() => expect(copy).toHaveBeenCalledTimes(1));
    const text = copy.mock.calls[0]?.[0] ?? '';
    expect(text).toContain('"number": 1,');
    expect(text.endsWith('}\n')).toBe(true);
    expect(JSON.parse(text)).toMatchObject({ number: 1, par: 3 });
    expect(text).toBe(jsonText());
    await screen.findByText('Copied to the clipboard.');
  });

  it('falls back to selectable text when the clipboard is unavailable', async () => {
    const copy = vi.fn<(text: string) => Promise<void>>(() => Promise.reject(new Error('denied')));
    render(<AuthorApp save={save} copy={copy} />);
    loadPuzzle(1);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy JSON' }));
    });
    expect(await screen.findByText(/Could not use the clipboard/)).toBeTruthy();
    expect((document.querySelector('details') as HTMLDetailsElement).open).toBe(true);
  });
});
