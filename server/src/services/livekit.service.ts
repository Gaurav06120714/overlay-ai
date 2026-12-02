import { AccessToken } from 'livekit-server-sdk';
import { env } from '../config/env';

export class LiveKitService {
  static configured(): boolean {
    return !!(env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET);
  }

  static async generateToken(userId: string, handle: string, roomId: string): Promise<string> {
    if (!this.configured()) throw new Error('Voice rooms not configured');
    const token = new AccessToken(env.LIVEKIT_API_KEY!, env.LIVEKIT_API_SECRET!, {
      identity: userId,
      name: handle,
    });
    token.addGrant({ room: `cv-studyroom-${roomId}`, roomJoin: true, canPublish: true, canSubscribe: true });
    return await token.toJwt();
  }
}
