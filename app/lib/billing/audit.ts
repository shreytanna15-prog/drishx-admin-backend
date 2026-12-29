import type { Prisma } from "@prisma/client";
import {
  recordAuditEvent,
  type AuditActor,
  type AuditRequestContext,
} from "@/app/lib/audit";

export type BillingAudit = {
  actor: AuditActor;
  request?: AuditRequestContext | null;
};

export function billingAudit(
  tx: Prisma.TransactionClient,
  audit: BillingAudit,
  input: {
    action: string;
    module: string;
    entityType: string;
    entityId: string;
    message: string;
    context?: Record<string, unknown>;
    reasonText?: string | null;
  }
) {
  return recordAuditEvent(tx, {
    action: input.action,
    module: input.module,
    entityType: input.entityType,
    entityId: input.entityId,
    actor: audit.actor,
    request: audit.request ?? null,
    message: input.message,
    context: input.context ?? null,
    reasonText: input.reasonText ?? null,
  });
}
