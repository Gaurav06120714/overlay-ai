import prisma from '../lib/prisma';
import { decryptMessage } from '../lib/messageCrypto';
import logger from '../lib/logger';

const USER_SELECT = { id: true, handle: true, displayName: true, avatarUrl: true } as const;

/** Group raw reaction rows into { emoji, count, mine } for the current viewer. */
function aggregateReactions(rows: { emoji: string; userId: string }[], viewerId: string) {
  const map = new Map<string, { emoji: string; count: number; mine: boolean }>();
  for (const r of rows) {
    const e = map.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false };
    e.count++;
    if (r.userId === viewerId) e.mine = true;
    map.set(r.emoji, e);
  }
  return [...map.values()];
}

export const MAX_NAME_LENGTH = 120;
export const MAX_DESCRIPTION_LENGTH = 500;
export const MAX_MEMBERS_DEFAULT = 20;
export const MAX_MESSAGE_LENGTH = 2000;

// ── Interfaces ──────────────────────────────────────────────────────────────
export interface CreateRoomInput {
  name?: string;
  description?: string;
  pinnedUrl?: string;
  pinnedTitle?: string;
}

export interface UpdateRoomInput {
  name?: string;
  description?: string;
  pinnedUrl?: string | null;
  pinnedTitle?: string | null;
  maxMembers?: number;
}

// ── Helpers ─────────────────────────────────────────────────────────────────
/** Allocate a unique 6-digit join code (retries on the rare collision). */
async function uniqueJoinCode(): Promise<string> {
  for (let i = 0; i < 12; i++) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const exists = await prisma.studyRoom.findUnique({ where: { joinCode: code }, select: { id: true } });
    if (!exists) return code;
  }
  throw new Error('Could not allocate a join code');
}

// Join codes live for 6 hours, then auto-rotate — a leaked/old code stops working
// so a stranger can't wander in and codes never clash across sessions.
const CODE_TTL_MS = 6 * 60 * 60 * 1000;
const codeExpiry = () => new Date(Date.now() + CODE_TTL_MS);

/** Lazily rotate a room's join code if it has expired. Returns the current code + expiry. */
async function ensureFreshCode(roomId: string): Promise<{ joinCode: string; codeExpiresAt: Date }> {
  const room = await prisma.studyRoom.findUnique({ where: { id: roomId }, select: { joinCode: true, codeExpiresAt: true } });
  if (room && room.codeExpiresAt && room.codeExpiresAt.getTime() > Date.now()) {
    return { joinCode: room.joinCode, codeExpiresAt: room.codeExpiresAt };
  }
  const joinCode = await uniqueJoinCode();
  const codeExpiresAt = codeExpiry();
  await prisma.studyRoom.update({ where: { id: roomId }, data: { joinCode, codeExpiresAt } });
  return { joinCode, codeExpiresAt };
}

const ROOM_SELECT = {
  id: true,
  name: true,
  description: true,
  ownerId: true,
  joinCode: true,
  codeExpiresAt: true,
  maxMembers: true,
  pinnedUrl: true,
  pinnedTitle: true,
  isArchived: true,
  createdAt: true,
  updatedAt: true,
} as const;

const MEMBER_SELECT = {
  id: true,
  role: true,
  lastReadAt: true,
  joinedAt: true,
  user: { select: USER_SELECT },
} as const;

/** Assert userId is a member of roomId; returns the membership row. Throws if not. */
async function assertMember(userId: string, roomId: string) {
  const member = await prisma.studyRoomMember.findUnique({
    where: { roomId_userId: { roomId, userId } },
    select: { id: true, role: true, lastReadAt: true },
  });
  if (!member) throw new Error('Not a member of this room');
  return member;
}

/** Assert userId is the owner of roomId. */
async function assertOwner(userId: string, roomId: string) {
  const room = await prisma.studyRoom.findFirst({
    where: { id: roomId, ownerId: userId },
    select: { id: true },
  });
  if (!room) throw new Error('Room not found');
}

/** Insert a system message into a room (e.g. "X joined", "X left"). */
async function systemMessage(roomId: string, senderId: string, text: string) {
  return prisma.roomMessage.create({
    data: { roomId, senderId, content: text, type: 'system' },
  });
}

// ── Service ─────────────────────────────────────────────────────────────────
export class StudyRoomService {
  /** Create a study room. The caller becomes the owner and first member. */
  static async create(userId: string, input: CreateRoomInput) {
    const name = (input.name || '').trim();
    if (!name) throw new Error('Room name is required');
    if (name.length > MAX_NAME_LENGTH) throw new Error('Room name too long');

    const description = (input.description || '').trim().slice(0, MAX_DESCRIPTION_LENGTH) || null;
    const pinnedUrl = (input.pinnedUrl || '').trim() || null;
    const pinnedTitle = (input.pinnedTitle || '').trim() || null;

    const room = await prisma.studyRoom.create({
      data: {
        name,
        description,
        ownerId: userId,
        joinCode: await uniqueJoinCode(),
        codeExpiresAt: codeExpiry(),
        pinnedUrl,
        pinnedTitle,
        members: { create: { userId, role: 'owner' } },
      },
      select: {
        ...ROOM_SELECT,
        members: { select: MEMBER_SELECT, orderBy: { joinedAt: 'asc' } },
        _count: { select: { members: true } },
      },
    });

    return { ...room, memberCount: room._count.members };
  }

  /** Join a room by its 6-digit code (any signed-in user). Idempotent. */
  static async joinByCode(userId: string, rawCode: string) {
    const code = String(rawCode || '').trim();
    if (!/^\d{6}$/.test(code)) throw new Error('Enter a valid 6-digit code');

    const room = await prisma.studyRoom.findUnique({
      where: { joinCode: code },
      select: { id: true, isArchived: true, maxMembers: true, codeExpiresAt: true, _count: { select: { members: true } } },
    });
    if (!room) throw new Error('No room found for that code');
    if (room.isArchived) throw new Error('This room has been archived');
    // Reject expired codes — they auto-rotate every 6h, so an old/leaked code is dead.
    if (room.codeExpiresAt && room.codeExpiresAt.getTime() < Date.now()) {
      throw new Error('This code has expired — ask the owner for the new one');
    }

    // Check if already a member (idempotent).
    const existing = await prisma.studyRoomMember.findUnique({
      where: { roomId_userId: { roomId: room.id, userId } },
      select: { id: true },
    });

    if (!existing) {
      if (room._count.members >= room.maxMembers) throw new Error('Room is full');
      await prisma.studyRoomMember.create({
        data: { roomId: room.id, userId, role: 'member' },
      });
      // System message
      const user = await prisma.user.findUnique({ where: { id: userId }, select: USER_SELECT });
      await systemMessage(room.id, userId, `${user?.displayName || user?.handle || 'Someone'} joined`);
    }

    return prisma.studyRoom.findUnique({
      where: { id: room.id },
      select: {
        ...ROOM_SELECT,
        members: { select: MEMBER_SELECT, orderBy: { joinedAt: 'asc' } },
        _count: { select: { members: true } },
      },
    });
  }

  /**
   * List all rooms the user is a member of, with last message preview,
   * unread count, and member count. Sorted by latest activity.
   */
  static async listMyRooms(userId: string) {
    const memberships = await prisma.studyRoomMember.findMany({
      where: { userId },
      select: {
        lastReadAt: true,
        room: {
          select: {
            ...ROOM_SELECT,
            _count: { select: { members: true } },
            messages: {
              take: 1,
              orderBy: { createdAt: 'desc' },
              select: {
                content: true,
                createdAt: true,
                sender: { select: { handle: true } },
              },
            },
          },
        },
      },
    });

    // Compute unread counts efficiently.
    const rooms = await Promise.all(
      memberships.map(async (m) => {
        const unread = await prisma.roomMessage.count({
          where: {
            roomId: m.room.id,
            createdAt: m.lastReadAt ? { gt: m.lastReadAt } : undefined,
            senderId: { not: userId },
          },
        });

        const { messages, _count, ...roomData } = m.room;
        const last = messages[0] ? { ...messages[0], content: decryptMessage(messages[0].content) } : null;
        return {
          ...roomData,
          memberCount: _count.members,
          lastMessage: last,
          unread,
        };
      }),
    );

    // Sort by latest message (rooms with no messages go to the end).
    rooms.sort((a, b) => {
      const ta = a.lastMessage?.createdAt ? new Date(a.lastMessage.createdAt).getTime() : 0;
      const tb = b.lastMessage?.createdAt ? new Date(b.lastMessage.createdAt).getTime() : 0;
      return tb - ta;
    });

    return { rooms };
  }

  /** Fetch one room with its members. Marks it as read for the caller. */
  static async getRoom(userId: string, roomId: string) {
    await assertMember(userId, roomId);

    // Auto-rotate the join code if its 6h TTL lapsed (so the owner always sees a live code).
    await ensureFreshCode(roomId);

    // Mark as read.
    await prisma.studyRoomMember.update({
      where: { roomId_userId: { roomId, userId } },
      data: { lastReadAt: new Date() },
    });

    const room = await prisma.studyRoom.findUnique({
      where: { id: roomId },
      select: {
        ...ROOM_SELECT,
        members: { select: MEMBER_SELECT, orderBy: { joinedAt: 'asc' } },
        _count: { select: { members: true } },
      },
    });
    if (!room) throw new Error('Room not found');
    return { ...room, memberCount: room._count.members };
  }

  /** Update mutable fields of a room (owner only). */
  static async updateRoom(userId: string, roomId: string, input: UpdateRoomInput) {
    await assertOwner(userId, roomId);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = {};
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name) throw new Error('Room name is required');
      if (name.length > MAX_NAME_LENGTH) throw new Error('Room name too long');
      data.name = name;
    }
    if (input.description !== undefined) {
      data.description = (input.description || '').trim().slice(0, MAX_DESCRIPTION_LENGTH) || null;
    }
    if (input.pinnedUrl !== undefined) data.pinnedUrl = (input.pinnedUrl || '').trim() || null;
    if (input.pinnedTitle !== undefined) data.pinnedTitle = (input.pinnedTitle || '').trim() || null;
    if (input.maxMembers !== undefined && Number.isFinite(input.maxMembers)) {
      data.maxMembers = Math.max(2, Math.min(50, Math.floor(input.maxMembers)));
    }

    return prisma.studyRoom.update({
      where: { id: roomId },
      data,
      select: { ...ROOM_SELECT, members: { select: MEMBER_SELECT, orderBy: { joinedAt: 'asc' } } },
    });
  }

  /** Leave a room. If the owner leaves, the oldest member is auto-promoted. */
  static async leaveRoom(userId: string, roomId: string) {
    const member = await assertMember(userId, roomId);

    if (member.role === 'owner') {
      // Find the next oldest member to promote.
      const nextOwner = await prisma.studyRoomMember.findFirst({
        where: { roomId, userId: { not: userId } },
        orderBy: { joinedAt: 'asc' },
        select: { userId: true },
      });

      if (nextOwner) {
        // Transfer ownership + remove the leaving owner.
        await prisma.$transaction([
          prisma.studyRoom.update({ where: { id: roomId }, data: { ownerId: nextOwner.userId } }),
          prisma.studyRoomMember.update({
            where: { roomId_userId: { roomId, userId: nextOwner.userId } },
            data: { role: 'owner' },
          }),
          prisma.studyRoomMember.delete({ where: { roomId_userId: { roomId, userId } } }),
        ]);
        const user = await prisma.user.findUnique({ where: { id: userId }, select: USER_SELECT });
        const promoted = await prisma.user.findUnique({ where: { id: nextOwner.userId }, select: USER_SELECT });
        await systemMessage(roomId, userId, `${user?.displayName || user?.handle} left. ${promoted?.displayName || promoted?.handle} is now the owner.`);
      } else {
        // Last member — delete the room.
        await prisma.studyRoom.delete({ where: { id: roomId } });
      }
    } else {
      await prisma.studyRoomMember.delete({ where: { roomId_userId: { roomId, userId } } });
      const user = await prisma.user.findUnique({ where: { id: userId }, select: USER_SELECT });
      await systemMessage(roomId, userId, `${user?.displayName || user?.handle} left`);
    }

    return { ok: true };
  }

  /** Delete a room (owner only). Cascades members + messages. */
  static async deleteRoom(userId: string, roomId: string) {
    await assertOwner(userId, roomId);
    await prisma.studyRoom.delete({ where: { id: roomId } });
    return { ok: true };
  }

  /** Kick a member from the room (owner only). */
  static async kickMember(userId: string, roomId: string, targetUserId: string) {
    await assertOwner(userId, roomId);
    if (userId === targetUserId) throw new Error('Cannot kick yourself');

    const target = await prisma.studyRoomMember.findUnique({
      where: { roomId_userId: { roomId, userId: targetUserId } },
      select: { id: true, user: { select: USER_SELECT } },
    });
    if (!target) throw new Error('User is not a member of this room');

    await prisma.studyRoomMember.delete({
      where: { roomId_userId: { roomId, userId: targetUserId } },
    });
    await systemMessage(roomId, userId, `${target.user.displayName || target.user.handle} was removed`);
    return { ok: true };
  }

  /** Transfer ownership to another member (owner only). */
  static async transferOwnership(userId: string, roomId: string, targetUserId: string) {
    await assertOwner(userId, roomId);
    if (userId === targetUserId) throw new Error('You are already the owner');

    const target = await prisma.studyRoomMember.findUnique({
      where: { roomId_userId: { roomId, userId: targetUserId } },
      select: { id: true, user: { select: USER_SELECT } },
    });
    if (!target) throw new Error('User is not a member of this room');

    await prisma.$transaction([
      prisma.studyRoom.update({ where: { id: roomId }, data: { ownerId: targetUserId } }),
      prisma.studyRoomMember.update({
        where: { roomId_userId: { roomId, userId: targetUserId } },
        data: { role: 'owner' },
      }),
      prisma.studyRoomMember.update({
        where: { roomId_userId: { roomId, userId } },
        data: { role: 'member' },
      }),
    ]);

    const owner = await prisma.user.findUnique({ where: { id: userId }, select: USER_SELECT });
    await systemMessage(roomId, userId, `${owner?.displayName || owner?.handle} transferred ownership to ${target.user.displayName || target.user.handle}`);
    return { ok: true };
  }

  /** Regenerate the join code (owner only). Invalidates the old one. */
  static async regenerateCode(userId: string, roomId: string) {
    await assertOwner(userId, roomId);
    const newCode = await uniqueJoinCode();
    const codeExpiresAt = codeExpiry();
    await prisma.studyRoom.update({ where: { id: roomId }, data: { joinCode: newCode, codeExpiresAt } });
    return { joinCode: newCode, codeExpiresAt };
  }

  /** Paginated message history for a room. Cursor-based, newest first, reversed for display. */
  static async getMessages(userId: string, roomId: string, cursor?: string, take = 50) {
    await assertMember(userId, roomId);

    const rows = await prisma.roomMessage.findMany({
      where: { roomId },
      orderBy: { createdAt: 'desc' },
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        content: true,
        type: true,
        createdAt: true,
        sender: { select: USER_SELECT },
        reactions: { select: { emoji: true, userId: true } },
      },
    });

    const hasMore = rows.length > take;
    const page = rows.slice(0, take).reverse(); // oldest → newest for rendering

    return {
      // Decrypt content + aggregate reactions per emoji ({ emoji, count, mine }).
      messages: page.map(({ reactions, ...m }) => ({
        ...m,
        content: decryptMessage(m.content),
        reactions: aggregateReactions(reactions, userId),
      })),
      nextCursor: hasMore ? rows[take].id : null,
    };
  }
}
