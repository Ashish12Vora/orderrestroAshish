import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  PurchaseRequestDto,
  PurchaseRequestStatus,
} from '@estiasipos-restaurant/types';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

const NEXT_STATUS: Record<PurchaseRequestStatus, PurchaseRequestStatus[]> = {
  DRAFT: ['PENDING_APPROVAL'],
  PENDING_APPROVAL: ['APPROVED', 'REJECTED'],
  APPROVED: ['CONVERTED'],
  REJECTED: [],
  CONVERTED: [],
};

@Injectable()
export class PurchaseRequestsService {
  constructor(private readonly prisma: PrismaService) {}

  listPurchaseRequests(branchId: string, status?: PurchaseRequestStatus) {
    return this.prisma.purchaseRequest.findMany({
      where: { branchId, ...(status ? { status } : {}) },
      include: {
        items: { include: { ingredient: true } },
        requestedBy: { select: { id: true, name: true } },
        approvedBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getPurchaseRequest(branchId: string, id: string) {
    const request = await this.prisma.purchaseRequest.findFirst({
      where: { id, branchId },
      include: {
        items: { include: { ingredient: true } },
        requestedBy: { select: { id: true, name: true } },
        approvedBy: { select: { id: true, name: true } },
      },
    });
    if (!request) throw new NotFoundException('Purchase request not found');
    return request;
  }

  async createPurchaseRequest(
    branchId: string,
    userId: string,
    dto: PurchaseRequestDto,
  ) {
    const ingredientIds = dto.items.map((i) => i.ingredientId);
    const ingredientCount = await this.prisma.ingredient.count({
      where: { id: { in: ingredientIds }, branchId },
    });
    if (ingredientCount !== new Set(ingredientIds).size) {
      throw new BadRequestException(
        'One or more ingredients not found in this branch',
      );
    }

    // Numbering used count()+1 with no lock: two concurrent creates picked the
    // same PR-xxxx and one failed with P2002 (500). Same discipline as GRN —
    // per-branch advisory lock, then the highest existing number, so a deleted
    // request cannot cause a collision either.
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`pr:${branchId}`}))`;
      const requestNumber = await this.nextRequestNumber(tx, branchId);
      return tx.purchaseRequest.create({
        data: {
          branchId,
          requestNumber,
          notes: dto.notes,
          requestedById: userId,
          items: {
            create: dto.items.map((i) => ({
              ingredientId: i.ingredientId,
              quantityRequested: i.quantityRequested,
              notes: i.notes,
            })),
          },
        },
        include: { items: true },
      });
    });
  }

  async updateStatus(
    branchId: string,
    id: string,
    userId: string,
    status: PurchaseRequestStatus,
  ) {
    const request = await this.getPurchaseRequest(branchId, id);
    const allowed = NEXT_STATUS[request.status];
    if (!allowed.includes(status)) {
      throw new BadRequestException(
        `Cannot move purchase request from ${request.status} to ${status}`,
      );
    }
    // Segregation of duties: the person who raised the request must not be the
    // one who approves it, or an inventory.manage holder can authorise any
    // spend themselves without a second pair of eyes.
    if (status === 'APPROVED' && request.requestedById === userId) {
      throw new BadRequestException(
        'A purchase request must be approved by someone other than its requester',
      );
    }
    return this.prisma.purchaseRequest.update({
      where: { id },
      data: {
        status,
        // Only stamp approvedById on the transition that actually approves it —
        // a later REJECTED-from-something-else path (none exist today, but if
        // one is added) must not silently attribute it to this approver.
        ...(status === 'APPROVED' ? { approvedById: userId } : {}),
      },
    });
  }

  private async nextRequestNumber(
    tx: Prisma.TransactionClient,
    branchId: string,
  ): Promise<string> {
    const last = await tx.purchaseRequest.findFirst({
      where: { branchId },
      orderBy: { requestNumber: 'desc' },
      select: { requestNumber: true },
    });
    const n = last ? Number(last.requestNumber.replace(/\D/g, '')) : 0;
    return `PR-${String(n + 1).padStart(4, '0')}`;
  }
}
