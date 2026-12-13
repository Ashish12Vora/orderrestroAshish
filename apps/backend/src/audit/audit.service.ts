import { Injectable } from '@nestjs/common';
import type { AuditLogListQueryDto } from '@nodedr-restaurant/types';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface RecordAuditLogInput {
  userId?: string | null;
  /** Restaurant the entry belongs to. Resolved from `userId` when omitted. */
  restaurantId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  metadata?: Prisma.InputJsonValue | null;
}

// Activates the `AuditLog` model (schema.prisma) as a real, queryable trail
// of who-did-what. Deliberately a thin, explicit helper — NOT a global
// interceptor — so each call site passes structured `metadata` that's
// actually meaningful for its own domain (e.g. `{ amount, reason }` for a
// refund, `{ before, changes }` for an edit) instead of a generic dumped
// request body.
//
// Phase 1 (2026-08) wires `.record()` into: staff create/update
// (modules/users/users.service.ts), order refund + cancel/void
// (modules/orders/orders.service.ts), menu item updates
// (modules/menu/menu.service.ts), and restaurant/branch settings changes
// (modules/settings/settings.service.ts) — the flows that matter most for
// an owner reviewing history. This is a deliberately scoped first pass, not
// an exhaustive sweep of every mutation in every module. Adding a new call
// site later is just: import `AuditModule` into that feature module, inject
// `AuditService` into its service, and call `.record()` once the mutation
// has actually committed.
//
// restaurantId is stamped onto every row (see the AuditLog model): the list
// queries filter on it directly, so a deleted user's history stays visible
// to its restaurant instead of vanishing with the SetNull userId.
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Pass the surrounding transaction's client as `client` when recording from inside `$transaction(async (tx) => ...)`.
   * The default client would borrow a SECOND pool connection while the transaction holds one, and under concurrent
   * requests every connection can end up held by a transaction waiting for another: a pool deadlock.
   */
  async record(
    input: RecordAuditLogInput,
    client: Pick<PrismaService, 'auditLog'> = this.prisma,
  ): Promise<void> {
    // Scope stamp: explicit input wins; otherwise resolve from the actor.
    // (One indexed users lookup; system rows with no actor stay null.)
    let restaurantId = input.restaurantId ?? null;
    if (!restaurantId && input.userId) {
      const actor = await this.prisma.user.findUnique({
        where: { id: input.userId },
        select: { restaurantId: true },
      });
      restaurantId = actor?.restaurantId ?? null;
    }
    await client.auditLog.create({
      data: {
        userId: input.userId ?? null,
        restaurantId,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId ?? null,
        metadata: input.metadata ?? undefined,
      },
    });
  }

  async list(restaurantId: string, query: AuditLogListQueryDto) {
    const { entity, action, userId, from, to, page, pageSize } = query;
    const where: Prisma.AuditLogWhereInput = {
      restaurantId,
      ...(userId ? { userId } : {}),
      ...(entity ? { entity } : {}),
      ...(action ? { action } : {}),
      ...(from || to
        ? {
            createdAt: {
              ...(from ? { gte: from } : {}),
              // A date-only "to" parses as that day's midnight; the whole day must count.
              ...(to
                ? {
                    lt: new Date(
                      to.getTime() +
                        (to.getTime() % 86_400_000 === 0 ? 86_400_000 : 1),
                    ),
                  }
                : {}),
            },
          }
        : {}),
    };

    const [data, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: { user: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      data,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  /** Every entry matching the filters (newest first), capped, for export. Read-only like everything else here. */
  async listForExport(restaurantId: string, query: AuditLogListQueryDto) {
    const first = await this.list(restaurantId, {
      ...query,
      page: 1,
      pageSize: 100,
    });
    const rows = [...first.data];
    for (
      let page = 2;
      page <= first.totalPages && rows.length < 20_000;
      page++
    ) {
      rows.push(
        ...(await this.list(restaurantId, { ...query, page, pageSize: 100 }))
          .data,
      );
    }
    return rows;
  }

  // Distinct entity types actually present for this restaurant — the
  // frontend derives its filter chips from this rather than a hardcoded
  // list, so a new `entity` string used at a future call site shows up
  // automatically (same idea as construction-erp's `distinct: ["entityType"]`
  // pattern).
  async listEntities(restaurantId: string): Promise<string[]> {
    const rows = await this.prisma.auditLog.findMany({
      where: { restaurantId },
      distinct: ['entity'],
      select: { entity: true },
      orderBy: { entity: 'asc' },
    });
    return rows.map((r) => r.entity);
  }
}
