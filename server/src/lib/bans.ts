// Suspended accounts (admin "Ban"). The source of truth is users.deletedAt; this Redis flag lets every
// request refuse a banned account cheaply, since sign-in passes otherwise stay valid for days.
import { redis } from './redis';

const key = (userId: string) => `banned:${userId}`;

export async function isBanned(userId: string): Promise<boolean> {
  try {
    return (await redis.exists(key(userId))) === 1;
  } catch {
    return false; // Redis down: don't lock everyone out; sign-in still checks the database.
  }
}

export async function setBanned(userId: string, banned: boolean): Promise<void> {
  if (banned) await redis.set(key(userId), '1');
  else await redis.del(key(userId));
}
