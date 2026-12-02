import jwt from 'jsonwebtoken';
import { env } from '../config/env';

// Mirrors web-backend/src/utils/jwt.ts — same JWT_SECRET, same payload shape.
// git-service only VERIFIES the user's access token (S1); web-backend signs it.
export interface JwtPayload {
  userId: string;
  tokenKind?: 'session' | 'extension';
  /** Unique token id on extension tokens — checked against the revocation denylist. */
  jti?: string;
}

// Pin HS256 to match web-backend's signer and reject any other algorithm
// (algorithm-confusion / "alg: none").
export function verifyToken(token: string): JwtPayload {
  return jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as JwtPayload;
}
