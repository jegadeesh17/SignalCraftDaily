import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testServices } from '../testing';
import { SplashApp } from './SplashApp';

afterEach(cleanup);

describe('splash card', () => {
  it('AC-19 shows the puzzle number, Par, difficulty, a board preview with no parts and Play', async () => {
    const { services } = testServices('scenario=returning');
    render(<SplashApp services={services} />);
    expect(await screen.findByRole('heading', { name: 'SignalCraft' })).toBeTruthy();
    expect(screen.getByText(/No\.\s*1/)).toBeTruthy();
    expect(screen.getByText(/Par\s*3/)).toBeTruthy();
    expect(screen.getByRole('img', { name: /Difficulty 1 of 3/ })).toBeTruthy();
    expect(screen.getByRole('img', { name: /no parts placed/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
  });

  it('AC-20 shows the solver count, or an invitation when nobody has solved', async () => {
    const first = testServices('scenario=returning&solvers=37');
    render(<SplashApp services={first.services} />);
    expect(await screen.findByText('37 solved')).toBeTruthy();
    cleanup();
    const none = testServices('scenario=returning&solvers=0');
    render(<SplashApp services={none.services} />);
    expect(await screen.findByText('Be the first to solve')).toBeTruthy();
  });

  it('AC-21 shows the rank and best part count of a player who solved it', async () => {
    const { services } = testServices('scenario=solved');
    render(<SplashApp services={services} />);
    expect(await screen.findByText('Par')).toBeTruthy();
    expect(screen.getByText('3 parts')).toBeTruthy();
    expect(screen.queryByText(/solved$/)).toBeNull();
  });

  it('labels an archive post', async () => {
    const { services } = testServices('scenario=returning&archive=1');
    render(<SplashApp services={services} />);
    expect(await screen.findByText(/Archive/)).toBeTruthy();
  });

  it('AC-22 Play hands the tap to the platform so the expanded view opens', async () => {
    const { services, platform } = testServices('scenario=returning');
    render(<SplashApp services={services} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Play' }));
    expect(platform.expand).toHaveBeenCalledTimes(1);
    expect(platform.expand.mock.calls[0]?.[0]).toBeInstanceOf(Event);
  });

  it('says what happened when the card cannot load, and retries', async () => {
    const { services } = testServices('scenario=returning');
    const splash = vi
      .fn()
      .mockRejectedValueOnce({ kind: 'unavailable' })
      .mockImplementation(() => services.api.splash());
    render(<SplashApp services={{ ...services, api: { ...services.api, splash } }} />);
    expect(await screen.findByText("Can't reach the signal box")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Play' })).toBeTruthy();
  });
});
