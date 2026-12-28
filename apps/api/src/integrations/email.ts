import type { Queryable } from '../db/pool.js';
import { logger } from '../utils/logger.js';

export interface EmailMessage {
  recipient: string;
  subject: string;
  templateName: string;
  templateData: Record<string, unknown>;
}

export async function sendSandboxEmail(db: Queryable, msg: EmailMessage): Promise<void> {
  try {
    await db.query(
      `INSERT INTO email_outbox (recipient, subject, template_name, template_data, status)
       VALUES ($1, $2, $3, $4::jsonb, 'sent')`,
      [msg.recipient, msg.subject, msg.templateName, JSON.stringify(msg.templateData)],
    );
    logger.info(
      { template: msg.templateName, recipientDomain: msg.recipient.split('@')[1] ?? 'unknown' },
      'Sandbox transactional email recorded in outbox',
    );
  } catch (err) {
    logger.warn(
      { template: msg.templateName, err: err instanceof Error ? err.message : String(err) },
      'Failed to record sandbox email notification',
    );
  }
}
