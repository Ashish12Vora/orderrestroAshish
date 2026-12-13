/* eslint-disable @typescript-eslint/require-await -- hand-built Prisma fakes */

// Call-site test: the byte-sniffing must actually run inside addDocumentFile,
// not just exist as an exported helper. The download endpoint echoes the
// stored MIME, so trusting a client-declared Content-Type is what let an HTML
// page ride in a .pdf slot.

import { BadRequestException } from '@nestjs/common';
import { OperationsService } from './operations.service';

function svc() {
  const create = jest.fn(async () => ({ id: 'f1' }));
  const prisma = {
    document: {
      findFirst: jest.fn(async () => ({ id: 'd1', files: [] })),
    },
    documentFile: {
      count: jest.fn(async () => 0),
      create,
    },
  } as never;
  return { s: new OperationsService(prisma, {} as never), create };
}

const file = (mimetype: string, buffer: Buffer) => ({
  originalname: 'x',
  mimetype,
  size: buffer.length,
  buffer,
});

describe('OperationsService.addDocumentFile — signature gating', () => {
  it('rejects an HTML payload declared as application/pdf and stores nothing', async () => {
    const { s, create } = svc();
    await expect(
      s.addDocumentFile(
        'b1',
        'd1',
        file('application/pdf', Buffer.from('<html><script>alert(1)</script>')),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(create).not.toHaveBeenCalled();
  });

  it('stores a genuine PDF', async () => {
    const { s, create } = svc();
    await s.addDocumentFile(
      'b1',
      'd1',
      file('application/pdf', Buffer.from('%PDF-1.7\n...', 'latin1')),
    );
    expect(create).toHaveBeenCalledTimes(1);
  });
});
