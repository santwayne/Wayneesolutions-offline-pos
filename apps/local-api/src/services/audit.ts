import type { AppContext } from '../context';
import type { AlertSeverity } from '@pos/shared';

export interface AuditInput {
  userId: number | null;
  action: string;
  message: string;
  entityType?: string;
  entityId?: number;
  severity?: AlertSeverity;
  /** Alerts are shown to the owner on the phone. */
  alert?: boolean;
  details?: Record<string, unknown>;
}

export function audit(ctx: AppContext, a: AuditInput): void {
  ctx.db
    .prepare(
      `INSERT INTO audit_events (user_id, action, entity_type, entity_id, severity, is_alert, message, details_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      a.userId,
      a.action,
      a.entityType ?? null,
      a.entityId ?? null,
      a.severity ?? 'info',
      a.alert ? 1 : 0,
      a.message,
      a.details ? JSON.stringify(a.details) : null,
    );
}
