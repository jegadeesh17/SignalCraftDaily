import { describe, expect, it } from 'vitest';
import { createFakeReddit } from './fake-reddit';
import type { RedditActions } from './reddit';

describe('fake Reddit actions', () => {
  it('AC-72: records createPuzzlePost calls and returns distinct post ids', async () => {
    const reddit = createFakeReddit();
    const first = await reddit.createPuzzlePost('SignalCraft #7');
    const second = await reddit.createPuzzlePost('SignalCraft #8');

    expect(first.postId).not.toBe(second.postId);
    expect(reddit.calls).toEqual([
      { method: 'createPuzzlePost', args: ['SignalCraft #7'] },
      { method: 'createPuzzlePost', args: ['SignalCraft #8'] },
    ]);
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(2);
    expect(reddit.callsTo('commentAsPlayer')).toEqual([]);
  });

  it('AC-102: the fake satisfies the RedditActions seam', () => {
    const seam: RedditActions = createFakeReddit();
    expect(Object.keys(seam).sort()).toEqual(
      expect.arrayContaining(['commentAsPlayer', 'createPuzzlePost', 'currentFlair', 'setFlairText']),
    );
  });

  it('records comments with the post id and text', async () => {
    const reddit = createFakeReddit();
    const { commentId } = await reddit.commentAsPlayer('t3_abc', 'SignalCraft #7: 3 parts');

    expect(commentId).toMatch(/^t1_/);
    expect(reddit.callsTo('commentAsPlayer')).toEqual([
      { method: 'commentAsPlayer', args: ['t3_abc', 'SignalCraft #7: 3 parts'] },
    ]);
  });

  it('holds one flair per user: set, read, replace, clear', async () => {
    const reddit = createFakeReddit();
    expect(await reddit.currentFlair('ada')).toBeNull();

    expect(await reddit.setFlairText('ada', 'Streak 3')).toBe('ok');
    expect(await reddit.currentFlair('ada')).toBe('Streak 3');
    expect(await reddit.currentFlair('grace')).toBeNull();

    await reddit.setFlairText('ada', 'Streak 4');
    expect(await reddit.currentFlair('ada')).toBe('Streak 4');

    expect(await reddit.setFlairText('ada', null)).toBe('ok');
    expect(await reddit.currentFlair('ada')).toBeNull();
  });

  it('starts with a flair a test gives it', async () => {
    const reddit = createFakeReddit({ flairs: { ada: 'Moderator' } });
    expect(await reddit.currentFlair('ada')).toBe('Moderator');
  });

  it('AC-72: a method told to fail rejects with the given error, and the call is still recorded', async () => {
    const reddit = createFakeReddit();
    reddit.failWith('createPuzzlePost', new Error('reddit is down'));

    await expect(reddit.createPuzzlePost('SignalCraft #9')).rejects.toThrow('reddit is down');
    expect(reddit.callsTo('createPuzzlePost')).toHaveLength(1);
  });

  it('a failure applies only to the named method', async () => {
    const reddit = createFakeReddit();
    reddit.failWith('commentAsPlayer');

    await expect(reddit.commentAsPlayer('t3_abc', 'hi')).rejects.toThrow();
    await expect(reddit.createPuzzlePost('SignalCraft #1')).resolves.toBeDefined();
    expect(await reddit.currentFlair('ada')).toBeNull();
  });

  it('a failure can be switched off again', async () => {
    const reddit = createFakeReddit();
    reddit.failWith('createPuzzlePost');
    reddit.failWith('createPuzzlePost', null);

    await expect(reddit.createPuzzlePost('SignalCraft #1')).resolves.toBeDefined();
  });

  it('setFlairText can report unavailable without throwing and leaves the flair alone', async () => {
    const reddit = createFakeReddit({ flairs: { ada: 'Old' } });
    reddit.failWith('setFlairText', 'unavailable');

    expect(await reddit.setFlairText('ada', 'Streak 1')).toBe('unavailable');
    expect(await reddit.currentFlair('ada')).toBe('Old');
    expect(reddit.callsTo('setFlairText')).toHaveLength(1);
  });

  it('a failing setFlairText that throws leaves the flair alone', async () => {
    const reddit = createFakeReddit({ flairs: { ada: 'Old' } });
    reddit.failWith('setFlairText', new Error('boom'));

    await expect(reddit.setFlairText('ada', 'Streak 1')).rejects.toThrow('boom');
    expect(await reddit.currentFlair('ada')).toBe('Old');
  });

  it('rejects the invalid inputs the live adapter rejects', async () => {
    const reddit = createFakeReddit();
    await expect(reddit.createPuzzlePost('   ')).rejects.toThrow(/title/i);
    await expect(reddit.commentAsPlayer('t3_abc', '')).rejects.toThrow(/text/i);
    await expect(reddit.setFlairText('', 'Streak 1')).rejects.toThrow(/username/i);
  });
});
