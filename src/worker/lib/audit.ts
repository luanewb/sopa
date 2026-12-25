import type { AuthUser } from '../../shared/types';

export async function logAudit(
  db: D1Database,
  user: Pick<AuthUser, 'id' | 'full_name'> | null | undefined,
  module: string,
  action: string,
  description: string
): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, description, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        user?.id ?? null,
        user?.full_name ?? 'Hệ thống',
        action,
        module,
        description.slice(0, 500),
        new Date().toISOString()
      )
      .run();
  } catch {
    // Audit logging must never block business operations
  }
}
