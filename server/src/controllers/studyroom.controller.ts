import { Request, Response } from 'express';
import { StudyRoomService } from '../services/studyroom.service';
import { LiveKitService } from '../services/livekit.service';
import logger from '../lib/logger';
import prisma from '../lib/prisma';
import { env } from '../config/env';

// Safe, user-facing error messages → HTTP status. Anything else is a 500.
const SAFE_ERRORS: Record<string, number> = {
  'Room name is required': 400,
  'Room name too long': 400,
  'Room not found': 404,
  'Not a member of this room': 403,
  'Enter a valid 6-digit code': 400,
  'No room found for that code': 404,
  'This room has been archived': 410,
  'Room is full': 409,
  'Cannot kick yourself': 400,
  'You are already the owner': 400,
  'User is not a member of this room': 404,
  'Voice rooms not configured': 503,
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

export class StudyRoomController {
  // POST /api/rooms — create a room.
  static async create(req: Request, res: Response): Promise<void> {
    try {
      res.status(201).json(await StudyRoomService.create(req.user!.userId, req.body ?? {}));
    } catch (error) {
      respondError(res, error, 'Create room error');
    }
  }

  // GET /api/rooms — list the caller's rooms.
  static async list(req: Request, res: Response): Promise<void> {
    try {
      res.json(await StudyRoomService.listMyRooms(req.user!.userId));
    } catch (error) {
      respondError(res, error, 'List rooms error');
    }
  }

  // POST /api/rooms/join — join by 6-digit code.
  static async join(req: Request, res: Response): Promise<void> {
    try {
      res.json(await StudyRoomService.joinByCode(req.user!.userId, req.body?.code));
    } catch (error) {
      respondError(res, error, 'Join room error');
    }
  }

  // GET /api/rooms/:id — one room with members.
  static async get(req: Request, res: Response): Promise<void> {
    try {
      res.json(await StudyRoomService.getRoom(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Get room error');
    }
  }

  // PATCH /api/rooms/:id — update mutable fields (owner only).
  static async update(req: Request, res: Response): Promise<void> {
    try {
      res.json(await StudyRoomService.updateRoom(req.user!.userId, req.params.id, req.body ?? {}));
    } catch (error) {
      respondError(res, error, 'Update room error');
    }
  }

  // DELETE /api/rooms/:id — delete a room (owner only).
  static async remove(req: Request, res: Response): Promise<void> {
    try {
      res.json(await StudyRoomService.deleteRoom(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Delete room error');
    }
  }

  // POST /api/rooms/:id/leave — leave a room.
  static async leave(req: Request, res: Response): Promise<void> {
    try {
      res.json(await StudyRoomService.leaveRoom(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Leave room error');
    }
  }

  // POST /api/rooms/:id/kick — kick a member (owner only).
  static async kick(req: Request, res: Response): Promise<void> {
    try {
      res.json(await StudyRoomService.kickMember(req.user!.userId, req.params.id, req.body?.userId));
    } catch (error) {
      respondError(res, error, 'Kick member error');
    }
  }

  // POST /api/rooms/:id/transfer — transfer ownership (owner only).
  static async transfer(req: Request, res: Response): Promise<void> {
    try {
      res.json(await StudyRoomService.transferOwnership(req.user!.userId, req.params.id, req.body?.userId));
    } catch (error) {
      respondError(res, error, 'Transfer ownership error');
    }
  }

  // POST /api/rooms/:id/regenerate-code — rotate the join code (owner only).
  static async regenerateCode(req: Request, res: Response): Promise<void> {
    try {
      res.json(await StudyRoomService.regenerateCode(req.user!.userId, req.params.id));
    } catch (error) {
      respondError(res, error, 'Regenerate code error');
    }
  }

  // GET /api/rooms/:id/messages — paginated message history.
  static async getMessages(req: Request, res: Response): Promise<void> {
    try {
      const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : undefined;
      const take = Math.min(100, Math.max(1, Number(req.query.take) || 50));
      res.json(await StudyRoomService.getMessages(req.user!.userId, req.params.id, cursor, take));
    } catch (error) {
      respondError(res, error, 'Get messages error');
    }
  }

  // POST /api/rooms/:id/voice-token — get LiveKit connection token.
  static async getVoiceToken(req: Request, res: Response): Promise<void> {
    try {
      if (!LiveKitService.configured()) {
        res.status(503).json({ error: 'Voice rooms not configured' });
        return;
      }
      
      const userId = req.user!.userId;
      const roomId = req.params.id;
      
      const member = await prisma.studyRoomMember.findUnique({
        where: { roomId_userId: { roomId, userId } },
        select: { id: true, user: { select: { handle: true, displayName: true } } }
      });
      
      if (!member) {
        res.status(403).json({ error: 'Not a member of this room' });
        return;
      }

      const token = await LiveKitService.generateToken(
        userId, 
        member.user.displayName || member.user.handle, 
        roomId
      );
      
      res.json({ token, url: env.LIVEKIT_URL });
    } catch (error) {
      respondError(res, error, 'Voice token error');
    }
  }
}
