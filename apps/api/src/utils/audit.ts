import type { Queryable } from '../db/pool.js';

export interface AuditInput {
  actorUserId?: string;
  actorRole?: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  requestId?: string;
  ipAddress?: string;
  outcome: 'allowed' | 'denied' | 'succeeded' | 'failed';
  details?: Record<string, unknown>;
}

export async function recordAudit(db: Queryable, entry: AuditInput): Promise<void> {
  try {
    await db.query(
      `INSERT INTO audit_logs (
         actor_user_id, actor_role, action, resource_type, resource_id,
         request_id, ip_address, outcome, details
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
      [
        entry.actorUserId ?? null,
        entry.actorRole ?? null,
        entry.action,
        entry.resourceType,
        entry.resourceId ?? null,
        entry.requestId ?? null,
        entry.ipAddress ?? null,
        entry.outcome,
        JSON.stringify(entry.details ?? {}),
      ],
    );
  } catch {
    // Audit write failures should not crash primary user responses, though logged upstream
  }
}
