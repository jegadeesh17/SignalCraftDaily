import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { AUTHOR_SENTINEL } from './dev/author/model';
import { LIBRARY_SENTINEL } from './shared/puzzles/library';

/**
 * Production build guards: the built client must not carry puzzle solutions
 * or the authoring page (AC-18, AC-110), must stay inside the size budgets
 * (AC-101) and must not reference third-party hosts (AC-102).
 */

const ROOT = path.resolve(import.meta.dirname, '..');
const CLIENT_DIR = path.join(ROOT, 'dist', 'client');
const VITE_BIN = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');

const KB = 1024;
const SPLASH_BUDGET = 100 * KB;
const GAME_BUDGET = 250 * KB;

/** Hosts the client may name: Reddit's own. */
const ALLOWED_HOSTS = [/(^|\.)reddit\.com$/, /(^|\.)redd\.it$/];
/**
 * URLs that are inert text inside bundled libraries and never requested:
 * W3C XML namespace identifiers (SVG, MathML, XLink) and React's
 * minified-error message link.
 */
const INERT_URLS = [/^https?:\/\/www\.w3\.org\/(\d{4}\/[\w/.-]+|XML\/\d{4}\/namespace)$/i, /^https:\/\/react\.dev\/errors\//];

const exec = promisify(execFile);

// --- guard helpers (exercised against known-bad fixtures below) ---

function readClientFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/** Files (as paths relative to the client dir) whose text contains any needle. */
function filesContaining(files: string[], dir: string, needles: string[]): string[] {
  return files
    .filter((file) => {
      const text = fs.readFileSync(file, 'latin1');
      return needles.some((needle) => text.includes(needle));
    })
    .map((file) => path.relative(dir, file));
}

/** Assets an HTML page loads: scripts and links, then JS modules they import statically. */
function reachableAssets(dir: string, htmlName: string): string[] {
  const html = fs.readFileSync(path.join(dir, htmlName), 'utf8');
  const queue = [...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="\/?([^"#?]+)"/g)].map(
    (m) => m[1] as string,
  );
  const seen = new Set<string>();
  while (queue.length > 0) {
    const name = queue.shift() as string;
    if (seen.has(name)) continue;
    seen.add(name);
    if (!name.endsWith('.js')) continue;
    const js = fs.readFileSync(path.join(dir, name), 'utf8');
    // Static imports and re-exports only: `import"./x.js"` and `from"./x.js"`.
    for (const m of js.matchAll(/\b(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)) {
      queue.push(m[1] as string);
    }
  }
  return [...seen].sort();
}

function gzipSize(dir: string, names: string[]): number {
  return names
    .filter((name) => /\.(js|css)$/.test(name))
    .reduce((sum, name) => sum + zlib.gzipSync(fs.readFileSync(path.join(dir, name)), { level: 9 }).length, 0);
}

/** URLs in the text that point at a host that is neither Reddit nor an inert identifier. */
function thirdPartyUrls(text: string): string[] {
  const urls = text.match(/https?:\/\/[^\s"'`)\\<>]+/g) ?? [];
  return [...new Set(urls)].filter((url) => {
    if (INERT_URLS.some((re) => re.test(url))) return false;
    let host: string;
    try {
      host = new URL(url).hostname;
    } catch {
      return true;
    }
    return !ALLOWED_HOSTS.some((re) => re.test(host));
  });
}

// --- the guards, proven able to fail ---

describe('guard helpers detect violations', () => {
  it('AC-18 AC-110: sentinel constants match the strings the build is searched for', () => {
    expect(LIBRARY_SENTINEL).toBe('sc-puzzle-library');
    expect(AUTHOR_SENTINEL).toBe('sc-puzzle-author');
  });

  it('AC-102: flags third-party hosts and lookalikes, allows Reddit and inert identifiers', () => {
    const bad = 'fetch("https://evil.example/x");x="http://reddit.com.evil.example/";y="https://notredd.it/a"';
    expect(thirdPartyUrls(bad)).toEqual([
      'https://evil.example/x',
      'http://reddit.com.evil.example/',
      'https://notredd.it/a',
    ]);
    const ok =
      'a="https://www.reddit.com/r/x";b="https://i.redd.it/p.png";c="http://www.w3.org/2000/svg";' +
      'd="https://react.dev/errors/";e="http://www.w3.org/XML/1998/namespace"';
    expect(thirdPartyUrls(ok)).toEqual([]);
    expect(thirdPartyUrls('x="https://www.w3.org/evil/path"')).toEqual(['https://www.w3.org/evil/path']);
  });

  describe('on a fixture build', () => {
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'build-guard-'));
    const write = (name: string, text: string): string => {
      const file = path.join(fixture, name);
      fs.writeFileSync(file, text);
      return file;
    };

    it('AC-18 AC-110: finds a sentinel in any file, including chunks', () => {
      const clean = write('clean.js', 'var a=1');
      const leaky = write('leaky.js', `var s="${LIBRARY_SENTINEL}"`);
      const author = write('author.js', `var s="${AUTHOR_SENTINEL}"`);
      expect(filesContaining([clean], fixture, [LIBRARY_SENTINEL, AUTHOR_SENTINEL])).toEqual([]);
      expect(filesContaining([clean, leaky, author], fixture, [LIBRARY_SENTINEL, AUTHOR_SENTINEL])).toEqual([
        'leaky.js',
        'author.js',
      ]);
    });

    it('AC-101: follows static imports and counts the gzipped size, but skips dynamic imports', () => {
      write('page.html', '<script type="module" src="/main.js"></script><link rel="stylesheet" href="/s.css">');
      write('main.js', 'import{a as e}from"./shared.js";import"./side.js";import("./lazy.js");export{b}from"./re.js";');
      for (const name of ['shared.js', 'side.js', 'lazy.js', 're.js']) write(name, 'var x=1');
      write('s.css', 'a{color:red}');
      expect(reachableAssets(fixture, 'page.html')).toEqual(['main.js', 're.js', 's.css', 'shared.js', 'side.js']);
      write('big.js', Array.from({ length: 4000 }, (_, i) => `var v${i}=${(i * 7919) % 100003};`).join(''));
      const size = gzipSize(fixture, ['big.js']);
      expect(size).toBeGreaterThan(10 * KB);
      expect(size).toBeLessThan(fs.statSync(path.join(fixture, 'big.js')).size);
      expect(gzipSize(fixture, ['x.woff2'])).toBe(0);
    });

    it('cleans up the fixture directory', () => {
      fs.rmSync(fixture, { recursive: true, force: true });
      expect(fs.existsSync(fixture)).toBe(false);
    });
  });
});

// --- the real production build ---

describe('production build', () => {
  let files: string[];

  beforeAll(async () => {
    try {
      await exec(process.execPath, [VITE_BIN, 'build'], {
        cwd: ROOT,
        maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, NODE_ENV: 'production' },
      });
    } catch (error) {
      const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };
      throw new Error(`vite build failed:\n${stdout}\n${stderr}`, { cause: error });
    }
    files = readClientFiles(CLIENT_DIR);
  }, 240_000);

  it('AC-18 AC-110: no library or authoring sentinel anywhere in dist/client', () => {
    expect(files.length).toBeGreaterThan(0);
    expect(filesContaining(files, CLIENT_DIR, [LIBRARY_SENTINEL, AUTHOR_SENTINEL])).toEqual([]);
  });

  it('AC-110: the authoring page is not part of the build', () => {
    expect(files.map((file) => path.basename(file))).not.toContain('author.html');
    expect(fs.existsSync(path.join(CLIENT_DIR, 'author.html'))).toBe(false);
  });

  it.each([
    ['splash.html', SPLASH_BUDGET],
    ['game.html', GAME_BUDGET],
  ])('AC-101: gzipped JS and CSS reachable from %s fit the budget', (page, budget) => {
    const assets = reachableAssets(CLIENT_DIR, page);
    expect(assets.some((name) => name.endsWith('.js'))).toBe(true);
    const size = gzipSize(CLIENT_DIR, assets);
    console.info(`${page}: ${(size / KB).toFixed(1)} KB gzipped of ${budget / KB} KB (${assets.join(', ')})`);
    expect(size).toBeGreaterThan(0);
    expect(size).toBeLessThanOrEqual(budget);
  });

  it('AC-102: no URL to a non-Reddit host in the client JS', () => {
    const js = files.filter((file) => file.endsWith('.js'));
    expect(js.length).toBeGreaterThan(0);
    const offenders = js.flatMap((file) =>
      thirdPartyUrls(fs.readFileSync(file, 'utf8')).map((url) => `${path.relative(CLIENT_DIR, file)}: ${url}`),
    );
    expect(offenders).toEqual([]);
  });
});
