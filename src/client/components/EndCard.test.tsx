import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PublicPuzzle } from '../../shared/api';
import type { Session } from '../game/session';
import { testServices } from '../testing';
import { EndCard } from './EndCard';
import type { EndCardProps } from './EndCard';

afterEach(cleanup);

const puzzle: PublicPuzzle = {
  number: 1,
  dateUtc: '2026-12-08',
  difficulty: 1,
  par: 3,
  rows: ['...#..', '.A.#..', 'a..#.A', '...#..', '...#..', '......'],
  tray: { bend: 3, splitter: 1 },
};
const solution = [
  { row: 2, col: 1, part: 'splitter', orientation: 0 },
  { row: 5, col: 1, part: 'bend', orientation: 2 },
  { row: 5, col: 5, part: 'bend', orientation: 1 },
] as const;
const session: Session = {
  status: 'solved',
  best: { parts: 3, rank: 'par', placements: [...solution] },
  revealedSolution: null,
  streak: 5,
  streakKnown: true,
  stats: { solvers: 40, atParPercent: 55 },
  flair: 'on',
  flairPrompt: null,
  sharedParts: null,
  keptBest: false,
};

function card(over: Partial<EndCardProps> = {}) {
  const { services } = testServices('scenario=solved');
  const props: EndCardProps = {
    services,
    puzzle,
    isArchive: false,
    loggedIn: true,
    session,
    save: { kind: 'idle' },
    nextPuzzleAt: '2026-12-09T00:00:00.000Z',
    serverNow: '2026-12-08T18:30:00.000Z',
    loadedAt: Date.now(),
    onImprove: vi.fn(),
    onRetrySave: vi.fn(),
    onSession: vi.fn(),
    ...over,
  };
  return { ...render(<EndCard {...props} />), props };
}

describe('end card', () => {
  it('AC-48 puts the streak and the countdown first', () => {
    card();
    const hero = document.querySelector('.log-hero');
    expect(hero?.textContent).toMatch(/5day streak/);
    expect(hero?.textContent).toMatch(/\d\d:\d\d:\d\d/);
    expect(screen.getByText('55% of 40 solvers hit Par')).toBeTruthy();
  });

  it('AC-49 replaces the countdown with "New puzzle is live" once the moment has passed', () => {
    card({ nextPuzzleAt: '2026-12-08T18:00:00.000Z' });
    expect(screen.getByText('New puzzle is live')).toBeTruthy();
    expect(document.querySelector('.log-clock')).toBeNull();
  });

  it('shows the streak as not yet counted while the newest save is pending', () => {
    card({ session: { ...session, streakKnown: false } });
    expect(screen.getByRole('img', { name: 'Streak not counted yet' })).toBeTruthy();
    expect(screen.getByText('Counts once your result is saved')).toBeTruthy();
  });

  it('AC-53 offers Retry after the automatic retries fail, and Retry calls back', () => {
    const { props } = card({ save: { kind: 'failed' } });
    expect(screen.getByText('Not saved yet')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(props.onRetrySave).toHaveBeenCalled();
  });

  it('AC-52 shows "Not saved yet" with no Retry button while retries are queued', () => {
    card({ save: { kind: 'retrying', retryInMs: 2000 } });
    expect(screen.getByText('Not saved yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('AC-85 Share is enabled again after an improvement', () => {
    card({ session: { ...session, sharedParts: 3 } });
    expect((screen.getByRole('button', { name: 'Shared' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    card({ session: { ...session, sharedParts: 4 } });
    expect((screen.getByRole('button', { name: 'Share result' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('AC-83, AC-118 a card opened after sharing shows Shared without a posted-text block it does not have', () => {
    card({ session: { ...session, sharedParts: 3 } });
    expect((screen.getByRole('button', { name: 'Shared' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText('Comment posted on this puzzle')).toBeNull();
  });

  it('AC-118 share confirmation disappears when best improves below shared parts and Share re-enables', async () => {
    const { services } = testServices('scenario=solved');
    const fourParts = [...solution, { row: 0, col: 5, part: 'bend' as const, orientation: 0 as const }];
    let currentSession: Session = {
      ...session,
      best: { parts: 4, rank: 'solved', placements: fourParts },
      sharedParts: null,
    };
    const baseProps: Omit<EndCardProps, 'session'> = {
      services,
      puzzle,
      isArchive: false,
      loggedIn: true,
      save: { kind: 'idle' },
      nextPuzzleAt: '2026-12-09T00:00:00.000Z',
      serverNow: '2026-12-08T18:30:00.000Z',
      loadedAt: Date.now(),
      onImprove: vi.fn(),
      onRetrySave: vi.fn(),
      onSession: (patch) => {
        currentSession = { ...currentSession, ...patch };
        rerender(<EndCard {...baseProps} session={currentSession} />);
      },
    };
    const { rerender } = render(<EndCard {...baseProps} session={currentSession} />);
    fireEvent.click(screen.getByRole('button', { name: 'Share result' }));
    expect(await screen.findByText('Comment posted on this puzzle')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Shared' }) as HTMLButtonElement).disabled).toBe(true);

    rerender(<EndCard {...baseProps} session={{ ...session, sharedParts: currentSession.sharedParts }} />);
    expect(screen.queryByText('Comment posted on this puzzle')).toBeNull();
    expect((screen.getByRole('button', { name: 'Share result' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('AC-86 shows no Share on a revealed puzzle', () => {
    card({ session: { ...session, status: 'revealed', best: null, revealedSolution: [...solution] } });
    expect(screen.queryByRole('button', { name: /Share/ })).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Daily log' })).getByText('Revealed')).toBeTruthy();
  });

  it('AC-64 a logged-out card shows rank, parts, read-only stats and the login offer calling showLogin, with no streak or flair UI', () => {
    const { props } = card({
      loggedIn: false,
      session: { ...session, flair: 'unset', flairPrompt: { currentFlair: 'Signal Tech' } },
    });
    expect(screen.getByText('Par')).toBeTruthy();
    expect(screen.getByText(/3 parts · Par\s*3/)).toBeTruthy();
    expect(screen.getByText('55% of 40 solvers hit Par')).toBeTruthy();
    const loginBtn = screen.getByRole('button', { name: 'Log in to keep your streak' });
    fireEvent.click(loginBtn);
    expect(props.services.platform.showLogin).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('day streak')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show my streak as flair' })).toBeNull();
    expect(screen.queryByText(/Flair unavailable/)).toBeNull();
  });

  it('AC-117 shows the replace-flair note with neutral info style and non-alert role, and skips it when blank', () => {
    card({
      session: { ...session, flair: 'unset', flairPrompt: { currentFlair: 'Signal Tech' } },
    });
    const note = screen.getByText(/This replaces your current flair, “Signal Tech”/);
    expect(note.className).toBe('flair-info');
    expect(note.getAttribute('role')).toBe('note');
    expect(screen.queryByRole('alert')).toBeNull();

    cleanup();
    card({
      session: { ...session, flair: 'unset', flairPrompt: { currentFlair: '' } },
    });
    expect(screen.queryByText(/This replaces your current flair/)).toBeNull();
  });

  it('AC-117 shows an error alert when a flair request cannot reach the server (from prompt or switch)', async () => {
    const { services } = testServices('scenario=flair-prompt');
    services.api.setFlair = vi.fn().mockRejectedValue({ kind: 'unavailable' });

    card({
      services,
      session: { ...session, flair: 'unset', flairPrompt: { currentFlair: 'Cable wrangler' } },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Show my streak as flair' }));
    const promptAlert = await screen.findByRole('alert');
    expect(promptAlert.className).toBe('flair-warn');
    expect(promptAlert.textContent).toMatch(/Couldn't reach the server/);

    cleanup();
    card({
      services,
      session: { ...session, flair: 'on', flairPrompt: null },
    });
    fireEvent.click(screen.getByRole('switch', { name: 'Streak flair' }));
    const switchAlert = await screen.findByRole('alert');
    expect(switchAlert.className).toBe('flair-warn');
    expect(switchAlert.textContent).toMatch(/Couldn't reach the server/);
  });
});
