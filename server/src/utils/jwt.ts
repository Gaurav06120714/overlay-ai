import jwt from 'jsonwebtoken';
import { env } from '../config/env';

export interface JwtPayload {
  userId: string;
  tokenKind?: 'session' | 'extension';
  /** Unique token id — set on extension tokens so they can be revoked (Redis denylist). */
  jti?: string;
}

// Pin HS256 explicitly on both sign and verify so a token can never be accepted
// under a different/weaker algorithm (algorithm-confusion / "alg: none").
const ALGORITHM = 'HS256' as const;

export const signToken = (payload: JwtPayload, expiresIn = '7d'): string => {
  return jwt.sign(payload, env.JWT_SECRET, { algorithm: ALGORITHM, expiresIn: expiresIn as any });
};

export const verifyToken = (token: string): JwtPayload => {
  return jwt.verify(token, env.JWT_SECRET, { algorithms: [ALGORITHM] }) as JwtPayload;
};
