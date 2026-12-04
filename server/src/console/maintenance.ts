// Maintenance mode. "read_only": changes are refused (GET still works). "full": the API answers 503 except for
// sign-in, health, remote config, telemetry and the admin console, so staff can always turn it off again.
import { Request, Response, NextFunction } from 'express';
import { getSetting, Maintenance } from './settings';

const ALWAYS_OPEN = ['/api/auth', '/api/health', '/api/config', '/api/admin', '/api/telemetry'];

export async function maintenanceGate(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.path.startsWith('/api') || ALWAYS_OPEN.some((p) => req.path.startsWith(p))) { next(); return; }
  let m: Maintenance;
  try { m = await getSetting<Maintenance>('maintenance'); } catch { next(); return; } // safe default: open
  if (!m.enabled) { next(); return; }
  const reading = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
  if (m.mode === 'read_only' && reading) { res.setHeader('X-Overlay-Maintenance', 'read_only'); next(); return; }
  res.setHeader('Retry-After', '300');
  res.status(503).json({ error: m.message || 'Overlay is down for maintenance. Please try again soon.', maintenance: { mode: m.mode, endsAt: m.endsAt ?? null } });
}
