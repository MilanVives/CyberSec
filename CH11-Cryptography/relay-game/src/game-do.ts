// The one Durable Object that holds the game: state, uploaded files, and the HTTP API.
import { DurableObject } from 'cloudflare:workers';
import {
  aliceAlarm, bobSubmit, callCA, endRound, forfeit, inject, mallory, malloryGuess, newGame,
  r4Flag, r4Upload, registerKey, send, setDirectory, startRound, teacherView, teamByCode, teamView, tick,
} from './game';
import { GameError, type FileRef, type GameState, type Payload, type TeamId } from './types';

export interface Env {
  GAME: DurableObjectNamespace<Game>;
  ASSETS: Fetcher;
  TEACHER_KEY: string;
}

export const MAX_FILE = 300 * 1024;

/** The repo is public, so a short or example key is a known key: refuse it everywhere. */
export function strongKey(key: string | undefined): key is string {
  return !!key && key.length >= 16 && key !== 'change-me';
}

interface FileMeta extends FileRef { team: TeamId | 0 } // 0 = teacher

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const err = (status: number, error: string) => json({ error }, status);

export class Game extends DurableObject<Env> {
  private g: GameState | null = null;
  private loaded = false;

  private async load(): Promise<GameState | null> {
    if (!this.loaded) { this.g = (await this.ctx.storage.get<GameState>('state')) ?? null; this.loaded = true; }
    return this.g;
  }

  private async save() { await this.ctx.storage.put('state', this.g); }

  async fetch(req: Request): Promise<Response> {
    try {
      return await this.route(req);
    } catch (e) {
      if (e instanceof GameError) return err(400, e.message);
      console.error(e);
      return err(500, 'Server error');
    }
  }

  /** Teacher key only from the header (never the URL, which ends up in logs), compared in constant time. */
  private isTeacher(req: Request) {
    const k = req.headers.get('X-Teacher-Key');
    if (!k || !strongKey(this.env.TEACHER_KEY)) return false;
    const enc = new TextEncoder();
    const a = enc.encode(k), b = enc.encode(this.env.TEACHER_KEY);
    return a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
  }

  private async route(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    const now = Date.now();

    if (path.startsWith('/api/teacher/')) {
      if (!strongKey(this.env.TEACHER_KEY))
        return err(503, 'The server has no safe teacher key. Set TEACHER_KEY to a random value of 16+ characters (openssl rand -hex 16).');
      if (!this.isTeacher(req)) return err(401, 'Wrong teacher key');
      const cmd = path.slice('/api/teacher/'.length);
      if (cmd === 'new' && req.method === 'POST') {
        await this.ctx.storage.deleteAll();
        this.g = newGame(now, Math.random); this.loaded = true;
        await this.save();
        return json({ teamCodes: this.g.teamCodes });
      }
      const g = await this.load();
      if (!g) return err(409, 'No game yet: press New game');
      tick(g, now);
      if (req.method === 'POST') {
        const body = await req.json<any>().catch(() => ({}));
        if (cmd === 'round') {
          const n = Number(body.n);
          if (![1, 2, 3, 4].includes(n)) throw new GameError('Round must be 1, 2, 3 or 4.');
          startRound(g, n as 1 | 2 | 3 | 4, now, Math.random);
        } else if (cmd === 'end') endRound(g);
        else if (cmd === 'forfeit') forfeit(g);
        else if (cmd === 'directory') setDirectory(g, !!body.on);
        else return err(404, 'Unknown command');
      }
      await this.save();
      return json(teacherView(g, now));
    }

    // Team routes need a valid team code (files also accept the teacher key).
    const g = await this.load();
    const team = g ? teamByCode(g, url.searchParams.get('code') ?? '') : null;
    const teacher = this.isTeacher(req);

    if (path.startsWith('/api/file/') && req.method === 'GET') {
      if (!g || (!team && !teacher)) return err(401, 'Unknown team code');
      return this.download(g, path.slice('/api/file/'.length), team, teacher, now);
    }
    if (!g || !team) return err(401, 'Unknown team code');
    const before = JSON.stringify(g);
    tick(g, now);

    if (path === '/api/state' && req.method === 'GET') {
      if (JSON.stringify(g) !== before) await this.save(); // polls only write when a timer fired
      return json(teamView(g, team, now));
    }
    if (path === '/api/upload' && req.method === 'POST') return this.upload(req, team);
    if (path === '/api/action' && req.method === 'POST') {
      const body = await req.json<any>().catch(() => { throw new GameError('Bad request body.'); });
      const extra = await this.act(g, team, body, now);
      await this.save();
      return json({ ...teamView(g, team, now), ...extra });
    }
    return err(404, 'Not found');
  }

  private async act(g: GameState, team: TeamId, b: any, now: number): Promise<Record<string, unknown>> {
    const idFn = () => crypto.randomUUID().slice(0, 8);
    switch (b?.type) {
      case 'registerKey': await registerKey(g, team, String(b.pem ?? '')); break;
      case 'send': send(g, team, await this.resolve(g, team, b.payload, now), now, idFn); break;
      case 'mallory': {
        const act = b.act?.type === 'tamper' ? { type: 'tamper' as const, payload: await this.resolve(g, team, b.act.payload, now) } : b.act;
        mallory(g, team, String(b.id), act, now); break;
      }
      case 'inject': inject(g, team, b.to, await this.resolve(g, team, b.payload, now), now, idFn); break;
      case 'bobSubmit': bobSubmit(g, team, String(b.secret ?? ''), b.verdict); break;
      case 'alarm': aliceAlarm(g, team); break;
      case 'callCA': return { fingerprint: callCA(g, team) };
      case 'guess': malloryGuess(g, team, String(b.guess ?? '')); break;
      case 'r4Upload': {
        const files = await this.resolve(g, team, { text: 'x', files: b.files }, now);
        r4Upload(g, team, files.files as [FileRef, FileRef, FileRef], b.hiddenIndex ?? null); break;
      }
      case 'r4Flag': r4Flag(g, team, Number(b.hider) as TeamId, b.index ?? null, b.secret ?? null); break;
      default: throw new GameError('Unknown action.');
    }
    return {};
  }

  /** Replace client-supplied file refs by the stored metadata; the team must be allowed to see each file. */
  private async resolve(g: GameState, team: TeamId, p: Payload, now: number): Promise<Payload> {
    const files: FileRef[] = [];
    for (const f of Array.isArray(p?.files) ? p.files.slice(0, 4) : []) {
      const meta = await this.ctx.storage.get<FileMeta>(`filemeta:${f?.id}`);
      if (!meta || !this.canSee(g, meta, team, now)) throw new GameError('Unknown file: upload it again.');
      files.push({ id: meta.id, name: meta.name, size: meta.size, sha256: meta.sha256 });
    }
    return { text: typeof p?.text === 'string' ? p.text : '', files };
  }

  /** Owner, or the file appears in what the team can see now, or in any finished round. */
  private canSee(g: GameState, meta: FileMeta, team: TeamId | null, now: number): boolean {
    if (team && meta.team === team) return true;
    const needle = `"id":"${meta.id}"`;
    if (team && JSON.stringify(teamView(g, team, now)).includes(needle)) return true;
    const finished = [...Object.values(g.rounds).filter(r => r?.phase === 'reveal'), g.r4?.phase === 'reveal' ? g.r4 : null];
    return JSON.stringify(finished).includes(needle);
  }

  private async upload(req: Request, team: TeamId): Promise<Response> {
    if (Number(req.headers.get('content-length') ?? 0) > MAX_FILE) return err(413, 'File too big (max 300 KB)');
    const buf = await req.arrayBuffer();
    if (buf.byteLength > MAX_FILE) return err(413, 'File too big (max 300 KB)');
    if (buf.byteLength === 0) return err(400, 'Empty file');
    const raw = req.headers.get('X-Filename') ?? 'file.bin';
    const name = decodeURIComponent(raw).replace(/[^\w.\-]/g, '_').slice(0, 80) || 'file.bin';
    const id = crypto.randomUUID().replace(/-/g, '');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
    const sha256 = [...digest].map(b => b.toString(16).padStart(2, '0')).join('');
    const meta: FileMeta = { id, name, size: buf.byteLength, sha256, team };
    await this.ctx.storage.put({ [`file:${id}`]: buf, [`filemeta:${id}`]: meta });
    return json({ id, name, size: buf.byteLength, sha256 });
  }

  private async download(g: GameState, id: string, team: TeamId | null, teacher: boolean, now: number): Promise<Response> {
    const meta = await this.ctx.storage.get<FileMeta>(`filemeta:${id}`);
    if (!meta) return err(404, 'No such file');
    if (!teacher && !this.canSee(g, meta, team, now)) return err(403, 'Not visible to your team');
    const buf = await this.ctx.storage.get<ArrayBuffer>(`file:${id}`);
    return new Response(buf, {
      headers: {
        'content-type': 'application/octet-stream',
        'content-disposition': `attachment; filename="${meta.name}"`,
        'cache-control': 'no-store',
      },
    });
  }
}
