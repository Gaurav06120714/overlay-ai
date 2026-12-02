/*
 * Real-time DM signals (Phase 8): delivery, read receipts, typing, presence.
 * DB-backed (self-skips without Postgres); io + notifications are mocked so the
 * test captures the emitted socket events without a socket server.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import net from 'net';
import type { PrismaClient } from '@prisma/client';

const emitToUser = vi.fn();
const isUserOnline = vi.fn().mockReturnValue(false);
vi.mock('../../realtime/io', () => ({ emitToUser, isUserOnline }));
vi.mock('../notification.service', () => ({
  NotificationService: { upsertMessageNotification: vi.fn(), clearMessageNotification: vi.fn() },
}));

function tcpReachable(host = '127.0.0.1', port = 5432, timeout = 500): Promise<boolean> {
  return new Promise((resolve) => {
    const s = new net.Socket();
    s.setTimeout(timeout);
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('timeout', () => { s.destroy(); resolve(false); });
    s.once('error', () => resolve(false));
    s.connect(port, host);
  });
}

let ready = false;
let prisma: PrismaClient;
let MessageService: typeof import('../message.service').MessageService;
const USER_IDS: string[] = [];
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://overlay:overlay@localhost:5432/overlay';

beforeAll(async () => {
  if (!(await tcpReachable())) return;
  ready = true;
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  prisma = (await import('../../lib/prisma')).default;
  MessageService = (await import('../message.service')).MessageService;
});

afterAll(async () => {
  if (!ready) return;
  for (const id of USER_IDS) await prisma.user.delete({ where: { id } }).catch(() => {});
});

async function mkUser() {
  const u = await prisma.user.create({ data: { handle: `dm_${Math.random().toString(36).slice(2, 9)}` }, select: { id: true, handle: true } });
  USER_IDS.push(u.id);
  return u;
}

describe('DM real-time signals', () => {
  it('send pushes dm:message to the recipient and persists it', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    emitToUser.mockClear();
    const a = await mkUser();
    const b = await mkUser();

    await MessageService.send(a.id, a.handle, b.handle, 'hello there');

    const call = emitToUser.mock.calls.find((c) => c[1] === 'dm:message');
    expect(call).toBeTruthy();
    expect(call![0]).toBe(b.id); // pushed to the recipient
    expect(call![2].message.content).toBe('hello there');
    expect(call![2].from.handle).toBe(a.handle);

    const stored = await prisma.message.findFirst({ where: { senderId: a.id, receiverId: b.id }, select: { content: true, readAt: true } });
    expect(stored).toMatchObject({ content: 'hello there', readAt: null });
  });

  it('opening the conversation marks read and pushes dm:read to the sender', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const a = await mkUser();
    const b = await mkUser();
    await MessageService.send(a.id, a.handle, b.handle, 'unread msg');

    emitToUser.mockClear();
    await MessageService.getConversation(b.id, b.handle, a.handle);
    // The message is now marked read in the DB (the returned page reflects
    // pre-update state by design — the receipt is pushed to the sender instead).
    const stored = await prisma.message.findFirst({ where: { senderId: a.id, receiverId: b.id }, select: { readAt: true } });
    expect(stored?.readAt).toBeTruthy();

    const readCall = emitToUser.mock.calls.find((c) => c[1] === 'dm:read');
    expect(readCall).toBeTruthy();
    expect(readCall![0]).toBe(a.id); // the sender is told it was read
    expect(readCall![2].by).toBe(b.id);
    expect(readCall![2].messageIds.length).toBeGreaterThan(0);
  });

  it('typing pushes dm:typing to the partner', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    const a = await mkUser();
    const b = await mkUser();
    emitToUser.mockClear();
    await MessageService.setTyping(a.id, b.handle);
    const typingCall = emitToUser.mock.calls.find((c) => c[1] === 'dm:typing');
    expect(typingCall).toBeTruthy();
    expect(typingCall![0]).toBe(b.id);
    expect(typingCall![2].from).toBe(a.id);
  });

  it('listConversations includes an online flag per partner', async () => {
    if (!ready) { expect(true).toBe(true); return; }
    isUserOnline.mockReturnValue(true);
    const a = await mkUser();
    const b = await mkUser();
    await MessageService.send(a.id, a.handle, b.handle, 'hi');
    const list = await MessageService.listConversations(b.id);
    expect(list.conversations[0]).toHaveProperty('online', true);
    isUserOnline.mockReturnValue(false);
  });
});
