import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { AllergensService } from './allergens.service';

function setup() {
  const tx = {
    allergenConfig: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn(),
    },
    allergenSubject: { findFirst: jest.fn(), create: jest.fn() },
    allergenRevision: { create: jest.fn() },
    allergenReview: { create: jest.fn() },
    supplier: { findMany: jest.fn().mockResolvedValue([]) },
    $queryRaw: jest.fn().mockResolvedValue([]),
  };
  const prisma = {
    $transaction: jest.fn((fn: (client: typeof tx) => Promise<unknown>) =>
      fn(tx),
    ),
  };
  const audit = { record: jest.fn() };
  const loader = { load: jest.fn() };
  const service = new AllergensService(
    prisma as never,
    audit as never,
    loader as never,
  );
  const graph = {
    enabled: true,
    catalogVersion: 'v1',
    catalog: [{ code: 'milk', name: 'Milk' }],
    nodes: {
      'ingredient:one': {
        key: 'ingredient:one',
        name: 'One',
        active: true,
        identity: {},
        dependencies: [],
        legacy: [],
        observedSupplierIds: [],
        unknownProvenance: false,
        revisions: [],
        reviews: [],
      },
    },
  };
  loader.load.mockResolvedValue(graph);
  return { service, tx, audit, loader, graph };
}
const actor = { id: 'reviewer', name: 'Reviewer', restaurantId: 'restaurant' };
const draft = {
  expectedHeads: [],
  sourceScope: 'All current suppliers',
  sources: [
    {
      supplierId: 'other-branch',
      reference: 'Sheet',
      evidenceDate: '2026-12-01',
      results: { milk: 'PRESENT' as const },
    },
  ],
};

describe('allergen evidence service', () => {
  it('rejects a subject outside the requested branch', async () => {
    const { service, tx } = setup();
    await expect(
      service.saveRevision('branch', 'ingredient', 'foreign', draft, actor),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.allergenRevision.create).not.toHaveBeenCalled();
  });
  it('rejects suppliers outside the requested branch', async () => {
    const { service, tx } = setup();
    await expect(
      service.saveRevision('branch', 'ingredient', 'one', draft, actor),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.allergenRevision.create).not.toHaveBeenCalled();
  });
  it('rejects a review when the composition changed after it was inspected', async () => {
    const { service, tx } = setup();
    await expect(
      service.review(
        'branch',
        'ingredient',
        'one',
        {
          revisionId: 'revision',
          fingerprint: '0'.repeat(64),
          expectedReviewHeads: [],
          coverageConfirmed: true,
          nextReviewAt: null,
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.allergenReview.create).not.toHaveBeenCalled();
  });
  it('rejects a stale settings update instead of silently overwriting the catalog', async () => {
    const { service, tx } = setup();
    await expect(
      service.saveSettings(
        'branch',
        {
          enabled: true,
          expectedVersion: 'old',
          reference: 'Local list',
          catalog: [{ code: 'milk', name: 'Milk' }],
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.allergenConfig.upsert).not.toHaveBeenCalled();
  });
  it('performs the required audit write in the same transaction and propagates its failure', async () => {
    const { service, tx, audit } = setup();
    tx.allergenConfig.upsert.mockResolvedValue({ version: 'new' });
    audit.record.mockRejectedValue(new Error('audit unavailable'));
    await expect(
      service.saveSettings(
        'branch',
        {
          enabled: true,
          expectedVersion: null,
          reference: 'Local list',
          catalog: [{ code: 'milk', name: 'Milk' }],
        },
        actor,
      ),
    ).rejects.toThrow('audit unavailable');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'allergens.settings' }),
      tx,
    );
  });
});
