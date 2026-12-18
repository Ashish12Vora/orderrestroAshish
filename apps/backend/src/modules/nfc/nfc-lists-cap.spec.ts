import { NfcService } from './nfc.service';

describe('NfcService list caps', () => {
  it('caps NFC tag list at 500 rows', async () => {
    const prisma = {
      nfcTag: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new NfcService(prisma as never, {} as never, {} as never);
    await service.list('b1');
    expect(prisma.nfcTag.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 500 }),
    );
  });
});
