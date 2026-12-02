import { useMemo, useState } from 'react';
import { PART_KINDS, runPulses } from '../../shared/engine';
import type { PartKind, Placement, Tray as TrayCounts } from '../../shared/engine';
import { getPuzzle, puzzleCount } from '../../shared/puzzles/library';
import type { LibraryPuzzle, PuzzleProblem } from '../../shared/puzzles/library';
import { Board } from '../../client/components/Board';
import { RunLever } from '../../client/components/RunLever';
import { StatusLine } from '../../client/components/StatusLine';
import type { StatusTone } from '../../client/components/StatusLine';
import { HatchDefs, Tray } from '../../client/components/Tray';
import { createBoardState, defaultSelection, editsLayout, reduce } from '../../client/game/board-state';
import type { BoardCommand, BoardState } from '../../client/game/board-state';
import { PART_LABEL } from '../../client/game/labels';
import { summarize } from '../../client/game/status';
import { lampsSoFar, leakMarks, overlayAt } from '../../client/game/trail';
import { useBoardInput } from '../../client/game/use-board-input';
import { usePrefersReducedMotion } from '../../client/game/use-reduced-motion';
import { useRunPlayer } from '../../client/game/use-run-player';
import { AUTHOR_SENTINEL, computePar, cycleCell, problems, serializePuzzle, toPuzzleJson } from './model';
import type { PuzzleDraft } from './model';

const SIZE = 6;
const MAX_FILE_NUMBER = 999;
const MAX_TRAY_COUNT = 9;
const DATA_FOLDER = 'src/shared/puzzles/data';

type Difficulty = 1 | 2 | 3;
type Counts = Record<PartKind, number>;

/** Everything the author edits. Par is not here: it is the solution's length. */
interface Editor {
  numberText: string;
  difficulty: Difficulty;
  rows: string[];
  counts: Counts;
  placements: Placement[];
  selected: PartKind | null;
}

// ---------------------------------------------------------------- saving

export type SaveOutcome =
  | { kind: 'saved'; file: string }
  | { kind: 'exists'; message: string }
  | { kind: 'refused'; problems: PuzzleProblem[] }
  | { kind: 'error'; message: string };

/** Sends the puzzle to the dev server. Never rejects: every failure is an outcome. */
export type SaveFn = (puzzle: LibraryPuzzle, overwrite: boolean) => Promise<SaveOutcome>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isProblemList(value: unknown): value is PuzzleProblem[] {
  return (
    Array.isArray(value) &&
    value.every((p) => isRecord(p) && typeof p.code === 'string' && typeof p.message === 'string')
  );
}

/** POST /__author/save on the prototype dev server (`npm run proto`). */
export const saveToDevServer: SaveFn = async (puzzle, overwrite) => {
  let response: Response;
  try {
    response = await fetch(`/__author/save${overwrite ? '?overwrite=1' : ''}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(puzzle),
    });
  } catch (error) {
    return { kind: 'error', message: `Could not reach the dev server: ${(error as Error).message}` };
  }
  // A body that is not JSON (for example an HTML 404) is reported below by its status.
  const body: unknown = await response.json().catch((): unknown => null);
  if (response.status === 200 && isRecord(body) && typeof body.file === 'string') {
    return { kind: 'saved', file: body.file };
  }
  if (response.status === 409) {
    const message = isRecord(body) && typeof body.error === 'string' ? body.error : 'That file already exists.';
    return { kind: 'exists', message };
  }
  if (response.status === 422 && isRecord(body) && isProblemList(body.problems)) {
    return { kind: 'refused', problems: body.problems };
  }
  const cause = isRecord(body) && typeof body.error === 'string' ? `: ${body.error}` : '';
  return { kind: 'error', message: `The dev server answered ${response.status}${cause}` };
};

const copyToClipboard = (text: string): Promise<void> =>
  typeof navigator !== 'undefined' && navigator.clipboard
    ? navigator.clipboard.writeText(text)
    : Promise.reject(new Error('The clipboard is not available'));

type SaveState = { kind: 'idle' } | { kind: 'saving' } | SaveOutcome;

// ---------------------------------------------------------------- draft helpers

const IDLE: SaveState = { kind: 'idle' };

const emptyCounts = (): Counts => ({ bend: 0, splitter: 0, bridge: 0, inverter: 0 });

/** The tray as the engine takes it: parts with a count of at least one. */
function trayOf(counts: Counts): TrayCounts {
  const tray: TrayCounts = {};
  for (const part of PART_KINDS) if (counts[part] > 0) tray[part] = counts[part];
  return tray;
}

/** Number text to an integer; anything that is not a number reads as 0, which is never a valid puzzle number. */
function parseCount(text: string): number {
  const n = Number.parseInt(text, 10);
  return Number.isNaN(n) ? 0 : n;
}

const clampCount = (n: number): number => Math.min(MAX_TRAY_COUNT, Math.max(0, n));

/** The placements that still fit: on a cell that is empty and within the tray counts. */
function fitPlacements(rows: readonly string[], counts: Counts, placements: readonly Placement[]): Placement[] {
  const used: Partial<Record<PartKind, number>> = {};
  const taken = new Set<string>();
  const kept: Placement[] = [];
  for (const p of placements) {
    const key = `${p.row}:${p.col}`;
    const soFar = used[p.part] ?? 0;
    if (rows[p.row]?.[p.col] !== '.' || taken.has(key) || soFar >= counts[p.part]) continue;
    taken.add(key);
    used[p.part] = soFar + 1;
    kept.push(p);
  }
  return kept;
}

function blankEditor(n: number): Editor {
  const rows = Array.from({ length: SIZE }, () => '.'.repeat(SIZE));
  const counts = { ...emptyCounts(), bend: 3 };
  const draft: PuzzleDraft = { number: n, difficulty: 1, rows, tray: trayOf(counts), solution: [] };
  return {
    numberText: String(n),
    difficulty: problems(draft).expectedDifficulty ?? 1,
    rows,
    counts,
    placements: [],
    selected: defaultSelection(trayOf(counts)),
  };
}

function editorFrom(puzzle: LibraryPuzzle): Editor {
  const counts = emptyCounts();
  for (const part of PART_KINDS) counts[part] = puzzle.tray[part] ?? 0;
  return {
    numberText: String(puzzle.number),
    difficulty: puzzle.difficulty,
    rows: [...puzzle.rows],
    counts,
    placements: puzzle.solution.map((s) => ({ ...s })),
    selected: defaultSelection(trayOf(counts)),
  };
}

/** The board the solution is placed on; null while the layout cannot be parsed (an emitter off the edge). */
function boardStateOf(editor: Editor): BoardState | null {
  const tray = trayOf(editor.counts);
  try {
    const state = createBoardState(editor.rows, tray, editor.placements);
    const selected = editor.selected !== null && tray[editor.selected] !== undefined ? editor.selected : defaultSelection(tray);
    return { ...state, selected };
  } catch {
    return null; // parseBoard throws on a layout that is not well formed yet
  }
}

/** The state handed to the input hook when there is no board to play. */
const BLANK_BOARD: BoardState = createBoardState(Array.from({ length: SIZE }, () => '.'.repeat(SIZE)), {});

const CELL_NAME: Record<string, string> = {
  '.': 'empty',
  '#': 'blocked',
  a: 'Amber emitter',
  c: 'Cyan emitter',
  A: 'Amber lamp',
  C: 'Cyan lamp',
};

/** An emitter fires inward, so it only works on an edge cell that is not a corner. */
function emitterMisplaced(char: string, row: number, col: number): boolean {
  if (char !== 'a' && char !== 'c') return false;
  const last = SIZE - 1;
  const onRowEdge = row === 0 || row === last;
  const onColEdge = col === 0 || col === last;
  return onRowEdge === onColEdge;
}

function weekdayOf(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
}

const fileName = (n: number): string => `${String(n).padStart(3, '0')}.json`;

// ---------------------------------------------------------------- the page

export interface AuthorAppProps {
  /** Where Save sends the puzzle. Defaults to the dev server endpoint. */
  save?: SaveFn;
  /** How Copy JSON reaches the clipboard. Defaults to the browser clipboard. */
  copy?: (text: string) => Promise<void>;
}

/**
 * The puzzle authoring page (dev only): open or start a puzzle, edit its
 * layout, tray and difficulty, place the solution on the same board the game
 * uses, run it, and save it once `checkPuzzle` finds no problems.
 */
export function AuthorApp({ save = saveToDevServer, copy = copyToClipboard }: AuthorAppProps) {
  const [editor, setEditor] = useState<Editor>(() => blankEditor(puzzleCount() + 1));
  const [loadNote, setLoadNote] = useState('');
  const [saveState, setSaveState] = useState<SaveState>(IDLE);
  const [copyNote, setCopyNote] = useState('');
  const [jsonOpen, setJsonOpen] = useState(false);
  const reduced = usePrefersReducedMotion();

  const run = useRunPlayer(() => undefined);
  const running = run.state.phase === 'running';
  const trace = run.state.trace;
  const done = run.state.phase === 'done' && trace !== null;

  /** Every edit that changes the puzzle: the last run and save result no longer describe it. */
  const change = (update: (previous: Editor) => Editor) => {
    setEditor(update);
    setSaveState(IDLE);
    setCopyNote('');
    run.reset();
  };

  const built = useMemo(() => boardStateOf(editor), [editor]);
  const boardState = built ?? BLANK_BOARD;

  const number = parseCount(editor.numberText);
  const tray = trayOf(editor.counts);
  const draft: PuzzleDraft = {
    number,
    difficulty: editor.difficulty,
    rows: editor.rows,
    tray,
    solution: editor.placements,
  };
  const report = problems(draft);
  const parValue = computePar(draft, editor.placements);
  const jsonText = serializePuzzle(toPuzzleJson(draft));

  const apply = (command: BoardCommand) => {
    const next = reduce(boardState, command);
    if (next === boardState) return;
    if (editsLayout(command)) {
      change((previous) => ({ ...previous, placements: [...next.placements], selected: next.selected }));
    } else {
      setEditor((previous) => ({ ...previous, selected: next.selected }));
    }
  };

  const startRun = () => {
    if (!built || running) return;
    run.start(runPulses(built.board, built.placements), reduced);
  };

  const input = useBoardInput({
    state: boardState,
    readOnly: false,
    running,
    apply,
    skipRun: run.skip,
    run: startRun,
  });

  // ---- puzzle form

  const loadSaved = () => {
    if (number < 1 || number > MAX_FILE_NUMBER) {
      setLoadNote(`Enter a puzzle number from 1 to ${MAX_FILE_NUMBER}.`);
      return;
    }
    const found = getPuzzle(number);
    if (!found) {
      setLoadNote(`No saved puzzle ${number}. The draft is unchanged; Save writes ${fileName(number)}.`);
      return;
    }
    change(() => editorFrom(found));
    setLoadNote(`Loaded puzzle ${number} from the library.`);
  };

  const startBlank = () => {
    change(() => blankEditor(puzzleCount() + 1));
    setLoadNote('Started a blank puzzle at the next free number.');
  };

  const setCount = (part: PartKind, text: string) => {
    const count = clampCount(parseCount(text));
    change((previous) => {
      const counts = { ...previous.counts, [part]: count };
      return { ...previous, counts, placements: fitPlacements(previous.rows, counts, previous.placements) };
    });
  };

  const cycle = (row: number, col: number) => {
    change((previous) => {
      const line = previous.rows[row] ?? '';
      const rows = previous.rows.map((r, i) =>
        i === row ? `${line.slice(0, col)}${cycleCell(line[col] ?? '.')}${line.slice(col + 1)}` : r
      );
      return { ...previous, rows, placements: fitPlacements(rows, previous.counts, previous.placements) };
    });
  };

  // ---- save and copy

  const doSave = async (overwrite: boolean) => {
    setSaveState({ kind: 'saving' });
    try {
      setSaveState(await save(toPuzzleJson(draft), overwrite));
    } catch (error) {
      setSaveState({ kind: 'error', message: `Save failed: ${(error as Error).message}` });
    }
  };

  const doCopy = async () => {
    try {
      await copy(jsonText);
      setCopyNote('Copied to the clipboard.');
    } catch {
      setCopyNote('Could not use the clipboard. Select the text below instead.');
      setJsonOpen(true);
    }
  };

  // ---- run result

  const overlay = useMemo(() => {
    if (!trace) return null;
    const frame = overlayAt(trace, run.state.frame);
    return run.state.phase === 'done' ? { ...frame, heads: [] } : frame;
  }, [trace, run.state.frame, run.state.phase]);
  const targets = useMemo(() => {
    if (!trace) return null;
    return done ? trace.targets : lampsSoFar(trace, run.state.frame);
  }, [trace, done, run.state.frame]);
  const summary = done ? summarize(trace) : null;
  const leaks = useMemo(() => (done ? leakMarks(trace) : []), [done, trace]);

  let tone: StatusTone = 'idle';
  let statusText: string;
  if (!built) {
    tone = 'fault';
    statusText = 'Fix the layout to play the board.';
  } else if (summary) {
    tone = summary.solved ? 'ok' : 'note';
    statusText = summary.text;
  } else if (running) {
    statusText = 'Running…';
  } else if (editor.placements.length === 0) {
    statusText = 'Place the solution parts, then press Run.';
  } else {
    statusText = 'Press Run to watch the pulses.';
  }

  const blocked = report.problems.length > 0;
  const saving = saveState.kind === 'saving';
  const saveLabel = number >= 1 && number <= MAX_FILE_NUMBER ? `Save puzzle ${number}` : 'Save puzzle';
  const misplaced = editor.rows.some((line, r) => [...line].some((ch, c) => emitterMisplaced(ch, r, c)));

  return (
    <main className="au" data-tool={AUTHOR_SENTINEL}>
      <header className="au-head">
        <h1 className="au-title">Puzzle authoring</h1>
        <p className="au-note">Dev tool. It runs only under npm run proto and is never part of the game build.</p>
      </header>

      <div className="au-setup">
        <section className="au-card" aria-labelledby="au-puzzle-title">
          <h2 id="au-puzzle-title" className="au-h2">
            Puzzle
          </h2>
          <div className="au-row">
            <label className="au-field" htmlFor="au-number">
              <span className="au-label">Puzzle number</span>
              <input
                id="au-number"
                className="au-input"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_FILE_NUMBER}
                value={editor.numberText}
                onChange={(e) => change((previous) => ({ ...previous, numberText: e.target.value }))}
              />
            </label>
            <button type="button" className="btn btn-quiet" onClick={loadSaved}>
              Load saved puzzle
            </button>
            <button type="button" className="btn btn-quiet" onClick={startBlank}>
              Start blank puzzle
            </button>
          </div>
          <p className="au-msg" role="status" aria-label="Load result">
            {loadNote}
          </p>

          <div className="au-row">
            <label className="au-field" htmlFor="au-difficulty">
              <span className="au-label">Difficulty</span>
              <select
                id="au-difficulty"
                className="au-input"
                value={editor.difficulty}
                onChange={(e) =>
                  change((previous) => ({ ...previous, difficulty: Number(e.target.value) as Difficulty }))
                }
              >
                <option value={1}>1</option>
                <option value={2}>2</option>
                <option value={3}>3</option>
              </select>
            </label>
            {report.expectedDifficulty !== null && report.expectedDifficulty !== editor.difficulty && (
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => {
                  const expected = report.expectedDifficulty;
                  if (expected !== null) change((previous) => ({ ...previous, difficulty: expected }));
                }}
              >
                {`Use difficulty ${report.expectedDifficulty}`}
              </button>
            )}
          </div>

          <fieldset className="au-fieldset">
            <legend className="au-label">Parts in the tray</legend>
            <div className="au-counts">
              {PART_KINDS.map((part) => (
                <label key={part} className="au-field">
                  <span className="au-label">{PART_LABEL[part]}</span>
                  <input
                    className="au-input num"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={MAX_TRAY_COUNT}
                    aria-label={`${PART_LABEL[part]} in tray`}
                    value={editor.counts[part]}
                    onChange={(e) => setCount(part, e.target.value)}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        </section>

        <section className="au-card" aria-labelledby="au-layout-title">
          <h2 id="au-layout-title" className="au-h2">
            Layout
          </h2>
          <p className="au-hint">
            Tap a cell to cycle empty, blocked, Amber emitter (a), Cyan emitter (c), Amber lamp (A), Cyan lamp (C).
            Emitters sit on edge cells that are not corners.
          </p>
          <div className="au-grid" role="group" aria-label="Layout editor">
            {editor.rows.map((line, r) =>
              [...line].map((ch, c) => {
                const wrong = emitterMisplaced(ch, r, c);
                return (
                  <button
                    key={`${r}:${c}`}
                    type="button"
                    className="au-cell"
                    data-edit-cell={`${r}:${c}`}
                    data-char={ch}
                    data-misplaced={wrong || undefined}
                    aria-label={`Row ${r + 1}, column ${c + 1}: ${CELL_NAME[ch] ?? 'unknown'}${
                      wrong ? ', must be on a non-corner edge' : ''
                    }. Activate to change it.`}
                    onClick={() => cycle(r, c)}
                  >
                    <span aria-hidden="true">{ch === '.' ? '' : ch}</span>
                  </button>
                );
              })
            )}
          </div>
        </section>
      </div>

      <section className="au-play" aria-labelledby="au-solution-title">
        <h2 id="au-solution-title" className="au-h2">
          Solution
        </h2>
        <HatchDefs />
        {built ? (
          <Board
            state={boardState}
            input={input}
            readOnly={false}
            overlay={overlay}
            targets={targets}
            shorts={done ? trace.shorts : []}
            leaks={leaks}
            annotation={null}
            sweeping={false}
            label={`Solution board, ${SIZE} by ${SIZE}`}
          />
        ) : (
          <p className="au-blocked" data-testid="board-blocked">
            The board cannot be played yet: every emitter must sit on an edge cell that is not a corner.
          </p>
        )}
        <StatusLine tone={tone}>{statusText}</StatusLine>
        {built && <Tray state={boardState} input={input} readOnly={false} feedback={input.feedback} />}
        <div className="play-actions">
          <button
            type="button"
            className="btn btn-quiet"
            disabled={editor.placements.length === 0 || running}
            onClick={() => apply({ type: 'clear' })}
          >
            Clear parts
          </button>
          <RunLever thrown={running || done} running={running} beckon={false} onRun={startRun} />
        </div>
      </section>

      <div className="au-review">
        <section className="au-card" aria-labelledby="au-checks-title">
          <h2 id="au-checks-title" className="au-h2">
            Checks
          </h2>
          <p className="au-par num" data-testid="par">
            {parValue === null ? 'Par –' : `Par ${parValue}`}
          </p>
          <p className="au-hint">
            {parValue === null
              ? 'No Par yet: place parts until every lamp lights.'
              : 'Par is the number of parts in this solution.'}
          </p>
          <p className="au-schedule" data-testid="schedule">
            {report.date === null
              ? 'No date for this number.'
              : `${report.date} · ${weekdayOf(report.date)} · expected difficulty ${report.expectedDifficulty ?? '–'}`}
          </p>
          {misplaced && (
            <p className="au-msg" data-tone="fault">
              An emitter is on a cell where it cannot fire. Move it to an edge cell that is not a corner.
            </p>
          )}
          {blocked ? (
            <ul className="au-problems" aria-label="Problems">
              {report.problems.map((p, i) => (
                <li key={`${p.code}:${i}`}>
                  <code className="au-code">{p.code}</code> {p.message}
                </li>
              ))}
            </ul>
          ) : (
            <p className="au-ok">No problems. This puzzle can be saved.</p>
          )}
        </section>

        <section className="au-card" aria-labelledby="au-save-title">
          <h2 id="au-save-title" className="au-h2">
            Save
          </h2>
          <div className="au-row">
            <button
              type="button"
              className="btn btn-bakelite"
              disabled={blocked || saving}
              aria-describedby="au-save-why"
              onClick={() => void doSave(false)}
            >
              {saveLabel}
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => void doCopy()}>
              Copy JSON
            </button>
          </div>
          <p id="au-save-why" className="au-hint">
            {blocked
              ? `Save is off until the ${report.problems.length === 1 ? 'problem' : `${report.problems.length} problems`} above ${
                  report.problems.length === 1 ? 'is' : 'are'
                } fixed. Copy JSON still works.`
              : `Writes ${DATA_FOLDER}/${fileName(number)}. Then add its import to FILES in src/shared/puzzles/library.ts and run npm run test:fast.`}
          </p>
          <div className="au-msg" role="status" aria-label="Save result" data-tone={saveTone(saveState)}>
            {saveState.kind === 'saving' && 'Saving…'}
            {saveState.kind === 'saved' &&
              `Saved ${saveState.file}. Next: add its import to FILES in library.ts, then run npm run test:fast.`}
            {saveState.kind === 'exists' && saveState.message}
            {saveState.kind === 'refused' && (
              <>
                The dev server refused the save:
                <ul className="au-problems">
                  {saveState.problems.map((p, i) => (
                    <li key={`${p.code}:${i}`}>{p.message}</li>
                  ))}
                </ul>
              </>
            )}
            {saveState.kind === 'error' && saveState.message}
          </div>
          {saveState.kind === 'exists' && (
            <button type="button" className="btn btn-quiet" onClick={() => void doSave(true)}>
              {`Overwrite ${fileName(number)}`}
            </button>
          )}
          <p className="au-msg" role="status" aria-label="Copy result">
            {copyNote}
          </p>
          <details className="au-json" open={jsonOpen} onToggle={(e) => setJsonOpen(e.currentTarget.open)}>
            <summary>Show JSON</summary>
            <textarea
              className="au-input au-textarea"
              readOnly
              rows={14}
              aria-label="Puzzle JSON"
              value={jsonText}
              onFocus={(e) => e.currentTarget.select()}
            />
          </details>
        </section>
      </div>
    </main>
  );
}

function saveTone(state: SaveState): 'fault' | 'ok' | undefined {
  if (state.kind === 'saved') return 'ok';
  return state.kind === 'refused' || state.kind === 'error' || state.kind === 'exists' ? 'fault' : undefined;
}
