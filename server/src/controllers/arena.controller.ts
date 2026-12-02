import { Request, Response } from 'express';
import { ArenaService } from '../services/arena.service';
import { emitArenaBoard, emitArenaProgress, getIO } from '../realtime/io';
import logger from '../lib/logger';

// Service error message → HTTP status. Anything unlisted is a 500.
const SAFE_ERRORS: Record<string, number> = {
  'Arena name is required': 400,
  'Arena name too long': 400,
  'Enter a valid 6-digit code': 400,
  "Owner can't leave — delete the arena instead": 400,
  'Arena not found': 404,
  'No arena found for that code': 404,
  'This arena is full': 409,
  'This arena has already ended': 409,
  'Arena already started': 409,
  'Arena is not live': 409,
};

const respondError = (res: Response, error: any, log: string) => {
  const status = SAFE_ERRORS[error?.message];
  if (status) {
    res.status(status).json({ error: error.message });
    return;
  }
  logger.error(error, log);
  res.status(500).json({ error: 'Something went wrong' });
};

export class ArenaController {
  // POST /api/arenas
  static async create(req: Request, res: Response): Promise<void> {
    try {
      const arena = await ArenaService.create(req.user!.userId, {
        name: req.body?.name,
        platform: req.body?.platform,
        durationMin: req.body?.durationMin,
      });
      res.status(201).json(arena);
    } catch (error) {
      respondError(res, error, 'Create arena error');
    }
  }

  // POST /api/arenas/join  { code }
  static async join(req: Request, res: Response): Promise<void> {
    try {
      const arena = await ArenaService.joinByCode(req.user!.userId, req.body?.code);
      res.json(arena);
    } catch (error) {
      respondError(res, error, 'Join arena error');
    }
  }

  // GET /api/arenas
  static async list(req: Request, res: Response): Promise<void> {
    try {
      res.json(await ArenaService.list(req.user!.userId));
    } catch (error) {
      respondError(res, error, 'List arenas error');
    }
  }

  // GET /api/arenas/:id
  static async get(req: Request, res: Response): Promise<void> {
    try {
      res.json(await ArenaService.get(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Get arena error');
    }
  }

  // POST /api/arenas/:id/start
  static async start(req: Request, res: Response): Promise<void> {
    try {
      res.json(await ArenaService.start(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Start arena error');
    }
  }

  // POST /api/arenas/:id/leave
  static async leave(req: Request, res: Response): Promise<void> {
    try {
      res.json(await ArenaService.leave(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Leave arena error');
    }
  }

  // POST /api/arenas/:id/report  { type: 'solved' | 'progress', passed?, total?, problemId?, points? }
  // The browser-extension overlay hits this from the real platform page. A REST relay
  // (not a direct socket) keeps the extension side simple + reliable; the backend then
  // pushes the update into the arena's socket room for the web viewers.
  static async report(req: Request, res: Response): Promise<void> {
    try {
      const userId = req.user!.userId;
      const arenaId = req.params.id;
      const type = req.body?.type;

      if (type === 'solved') {
        // Server decides the points from the reported slug (see ArenaService.recordSolve);
        // an optional `code` snapshot enables the code-similarity anti-cheat.
        const code = typeof req.body?.code === 'string' ? req.body.code.slice(0, 200_000) : undefined;
        const board = await ArenaService.recordSolve(userId, arenaId, String(req.body?.slug ?? ''), code, getIO());
        await emitArenaBoard(arenaId); // update web viewers live
        res.json({ ok: true, board });
        return;
      }

      // Ephemeral progress — verify membership, then just broadcast (no DB write).
      const board = await ArenaService.get(userId, arenaId); // throws if not a member
      const passed = Math.max(0, Math.min(9999, Math.floor(Number(req.body?.passed) || 0)));
      const total = Math.max(0, Math.min(9999, Math.floor(Number(req.body?.total) || 0)));
      const problemId = typeof req.body?.problemId === 'string' ? req.body.problemId.slice(0, 64) : '';
      emitArenaProgress(arenaId, { userId, problemId, passed, total });
      res.json({ ok: true, board: board.members });
    } catch (error) {
      respondError(res, error, 'Arena report error');
    }
  }

  // POST /api/arenas/:id/end — owner finishes the arena (freeze → results).
  static async end(req: Request, res: Response): Promise<void> {
    try {
      res.json(await ArenaService.end(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'End arena error');
    }
  }

  // DELETE /api/arenas/:id
  static async remove(req: Request, res: Response): Promise<void> {
    try {
      res.json(await ArenaService.remove(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Delete arena error');
    }
  }
}
