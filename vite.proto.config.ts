import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { defineConfig } from 'vite';
import type { Plugin, ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

const SAVE_PATH = '/__author/save';
const MAX_BODY_BYTES = 64 * 1024;
const DATA_DIR = path.resolve(import.meta.dirname, 'src/shared/puzzles/data');

// The part of src/dev/author/model.ts used here. Typed locally because the
// tool config project must not include src/dev.
interface SaveModule {
  savePuzzle(
    body: unknown,
    store: { exists(file: string): boolean; write(file: string, text: string): void },
    options: { overwrite: boolean }
  ): { status: number };
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new RangeError('Request body is too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

/**
 * Dev only (`apply: 'serve'`): POST /__author/save writes a checked puzzle into
 * the library data folder. The checking and file naming live in
 * src/dev/author/model.ts, loaded through Vite so this config never imports src/dev.
 */
function authorSave(): Plugin {
  return {
    name: 'author-save',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(SAVE_PATH, (req, res, next) => {
        if (req.method !== 'POST') {
          res.setHeader('Allow', 'POST');
          send(res, 405, { error: 'Use POST' });
          return;
        }
        if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
          send(res, 415, { error: 'Send Content-Type: application/json' });
          return;
        }
        const overwrite = new URL(req.url ?? '', 'http://localhost').searchParams.get('overwrite') === '1';
        void (async () => {
          let body: unknown;
          try {
            body = JSON.parse(await readBody(req));
          } catch (error) {
            send(res, 400, { error: `Could not read a JSON body: ${(error as Error).message}` });
            return;
          }
          const { savePuzzle } = (await server.ssrLoadModule('/dev/author/model.ts')) as SaveModule;
          const result = savePuzzle(
            body,
            {
              exists: (file) => fs.existsSync(path.join(DATA_DIR, file)),
              write: (file, text) => fs.writeFileSync(path.join(DATA_DIR, file), text, 'utf8'),
            },
            { overwrite }
          );
          send(res, result.status, result);
        })().catch(next);
      });
    },
  };
}

// Prototype dev server: serves src/ directly with the mock adapters
// (run with --mode mock, see the "proto" script). Not part of the Devvit build.
export default defineConfig({
  root: 'src',
  plugins: [react(), tailwind(), authorSave()],
  server: { port: 5173 },
});
