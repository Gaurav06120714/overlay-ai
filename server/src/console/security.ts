// Security events: suspicious sign-ins, 2FA changes, role changes. Stored in the audit trail (action "security").
import { Request } from 'express';
import { adminPrisma } from '../lib/prisma';
import logger from '../lib/logger';
import { countryOf } from './telemetry';

export function securityEvent(kind: string, userId: string | null, req: Request | null, details: Record<string, unknown> = {}, severity: 'info' | 'warning' | 'critical' = 'info'): void {
  try {
    Promise.resolve(adminPrisma.auditLog.create({
      data: { userId, action: 'security', targetType: 'security', targetId: userId, ip: req?.ip || null,
        metadata: JSON.parse(JSON.stringify({ kind, severity, ...details, userAgent: String(req?.headers['user-agent'] || '').slice(0, 200) })) },
    })).catch((err) => logger.warn({ err }, 'security event write failed'));
  } catch (err) { logger.warn({ err }, 'security event write failed'); }
}

const subnet = (ip: string | null | undefined) => (ip || '').replace(/^::ffff:/, '').split('.').slice(0, 3).join('.');
const deviceClass = (ua: string) => `${/Mac|Macintosh/.test(ua) ? 'mac' : /Windows/.test(ua) ? 'win' : /iPhone|iPad/.test(ua) ? 'ios' : /Android/.test(ua) ? 'android' : /Linux/.test(ua) ? 'linux' : 'other'}`;

/**
 * Looks at a fresh sign-in for signs of trouble:
 *  • new network AND new kind of device compared with the last 20 sign-ins,
 *  • a country never seen for this account,
 *  • one IP signing in to many different accounts in 24 h (account farming / abuse).
 * Returns the reasons (empty = looks normal). Never throws. Flagged sign-ins go to admin → Security only: the person
 * already gets the designed "You signed in to Overlay" mail for every sign-in (lifecycleMail.service).
 */
export async function inspectLogin(userId: string, req: Request): Promise<string[]> {
  try {
    const ip = req.ip || null;
    const ua = String(req.headers['user-agent'] || '');
    const country = countryOf(req);
    const since = new Date(Date.now() - 24 * 3600_000);
    const [prev, sameIpAccounts] = await Promise.all([
      adminPrisma.auditLog.findMany({ where: { userId, action: 'login' }, orderBy: { createdAt: 'desc' }, skip: 1, take: 20, select: { ip: true, metadata: true } }),
      ip ? adminPrisma.auditLog.findMany({ where: { ip, action: 'login', createdAt: { gte: since } }, distinct: ['userId'], select: { userId: true } }) : Promise.resolve([]),
    ]);
    const reasons: string[] = [];
    if (prev.length >= 2) {
      const nets = new Set(prev.map((p) => subnet(p.ip)));
      const devices = new Set(prev.map((p) => deviceClass(String((p.metadata as { userAgent?: string })?.userAgent || ''))));
      if (!nets.has(subnet(ip)) && !devices.has(deviceClass(ua))) reasons.push('new network and new device');
      const countries = new Set(prev.map((p) => (p.metadata as { country?: string })?.country).filter(Boolean));
      if (country && countries.size && !countries.has(country)) reasons.push(`new country (${country})`);
    }
    if (sameIpAccounts.length >= 5) reasons.push(`${sameIpAccounts.length} accounts signed in from this IP in 24 h`);
    if (reasons.length) securityEvent('suspicious_login', userId, req, { reasons, country }, sameIpAccounts.length >= 5 ? 'critical' : 'warning');
    return reasons;
  } catch (err) {
    logger.warn({ err }, 'login inspection failed');
    return [];
  }
}
