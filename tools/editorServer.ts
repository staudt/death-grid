import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { Plugin } from 'vite';

export function levelFiles(root: string): Plugin {
  return {
    name: 'local-level-files',
    apply: 'serve',
    configureServer(server) {
      // Browser tests save only under Playwright's disposable output directory.
      const directory = server.config.mode === 'editor-test' ? join(server.config.root, 'test-results', 'levels') : root;
      if (directory !== root) mkdirSync(directory, { recursive: true });
      server.middlewares.use('/__levels', async (req, res) => {
        const send = (status: number, value: unknown) => {
          res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(value));
        };
        const host = req.headers.host ?? '';
        if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host) ||
          !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) {
          return send(403, 'Use localhost to access project files.');
        }
        const name = req.url?.slice(1) ?? '';
        if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name)) {
          return send(400, 'Use 1-64 letters, numbers, hyphens or underscores.');
        }
        const file = join(directory, name + '.json');
        try {
          if (req.method === 'GET') {
            if (!existsSync(file)) return send(404, 'No such level.');
            if (!lstatSync(file).isFile()) return send(400, 'Invalid level path.');
            return send(200, JSON.parse(readFileSync(file, 'utf8')));
          }
          if (req.method !== 'POST' || req.headers.origin !== 'http://' + host ||
            req.headers['content-type'] !== 'application/json') return send(403, 'Local editor requests only.');
          let body = '';
          req.setEncoding('utf8');
          for await (const chunk of req) {
            body += chunk;
            if (body.length > 2_000_000) return send(413, 'Level too large.');
          }
          const { level, previous } = JSON.parse(body);
          if (level?.version !== 2 || !Array.isArray(level.rows) || !level.brushes || !level.name) {
            return send(400, 'Expected a v2 level.');
          }
          const data = JSON.stringify(level, null, 2) + '\n';
          if (!previous) {
            if (existsSync(file)) return send(409, 'File exists. Choose another name or open it first.');
            writeFileSync(file, data, { flag: 'wx' });
          } else {
            if (!existsSync(file) || !lstatSync(file).isFile() ||
              JSON.stringify(JSON.parse(readFileSync(file, 'utf8'))) !== JSON.stringify(previous)) {
              return send(409, 'File changed on disk. Save under another name.');
            }
            const temp = join(directory, randomUUID() + '.tmp');
            writeFileSync(temp, data, { flag: 'wx' });
            try { renameSync(temp, file); }
            finally { if (existsSync(temp)) unlinkSync(temp); }
          }
          send(200, name);
        } catch (err) {
          send(400, err instanceof Error ? err.message : 'Could not access the level.');
        }
      });
    },
  };
}
