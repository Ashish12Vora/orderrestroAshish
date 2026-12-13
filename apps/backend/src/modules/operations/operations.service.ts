import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  DocumentDto,
  EquipmentDto,
  ServiceLogDto,
} from '@estiasipos-restaurant/types';
import { addDaysToDate, localDate } from '../../common/time';
import { BranchTimeService } from '../../common/services/branch-time.service';
import { PrismaService } from '../../prisma/prisma.service';

export const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Rejects an upload whose bytes do not match its declared type. Only the
 * "dangerous to serve" cases are strict: a browser-renderable type (text/html,
 * svg) can never pass, because the declared MIME is what the download endpoint
 * echoes back. Office documents and text are lenient about their exact subtype
 * (a .docx and a .xlsx are both zip files).
 */
export function assertAttachmentSignature(buf: Buffer, declared: string): void {
  const starts = (...sig: number[]) => sig.every((b, i) => buf[i] === b);
  const isZip = starts(0x50, 0x4b, 0x03, 0x04); // docx/xlsx (OOXML)
  const isPdf = starts(0x25, 0x50, 0x44, 0x46); // %PDF
  const isPng = starts(0x89, 0x50, 0x4e, 0x47);
  const isJpeg = starts(0xff, 0xd8, 0xff);
  const isGif = starts(0x47, 0x49, 0x46);
  const isWebp =
    starts(0x52, 0x49, 0x46, 0x46) &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50;
  // Legacy .doc/.xls are OLE2 compound files.
  const isOle = starts(0xd0, 0xcf, 0x11, 0xe0);

  const ok =
    declared === 'application/pdf'
      ? isPdf
      : declared === 'image/png'
        ? isPng
        : declared === 'image/jpeg'
          ? isJpeg
          : declared === 'image/webp'
            ? isWebp
            : declared === 'image/gif'
              ? isGif
              : declared === 'application/msword' ||
                  declared === 'application/vnd.ms-excel'
                ? isOle
                : declared ===
                      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
                    declared ===
                      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                  ? isZip
                  : // text/plain, text/csv: must not start with an HTML/SVG
                    // payload that a browser would render.
                    !/^\s*<(!doctype|html|svg|script|\?xml)/i.test(
                      buf.subarray(0, 256).toString('utf8'),
                    );
  if (!ok) {
    throw new BadRequestException(
      'The file content does not match its type. Attach a real PDF, image, text, Word or Excel file.',
    );
  }
}
const ATTACHMENT_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const asDate = (d: string) => new Date(`${d}T00:00:00.000Z`);

/** Next service date for equipment with a service interval, else null. */
export function nextDue(
  lastServiced: string | null,
  intervalDays: number | null | undefined,
): string | null {
  if (!lastServiced || !intervalDays) return null;
  return addDaysToDate(lastServiced, intervalDays);
}

@Injectable()
export class OperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly time: BranchTimeService,
  ) {}

  // --- Equipment -----------------------------------------------------------

  async listEquipment(branchId: string) {
    const [rows, tz] = await Promise.all([
      this.prisma.equipment.findMany({
        where: { branchId, isActive: true },
        orderBy: [
          { nextDueAt: { sort: 'asc', nulls: 'last' } },
          { name: 'asc' },
        ],
      }),
      this.time.tzForBranch(branchId),
    ]);
    const today = localDate(new Date(), tz);
    return rows.map((e) => {
      const due = e.nextDueAt?.toISOString().slice(0, 10) ?? null;
      return {
        ...e,
        overdue: due != null && due < today,
        dueSoon: due != null && due >= today && due <= addDaysToDate(today, 7),
      };
    });
  }

  createEquipment(branchId: string, dto: EquipmentDto) {
    const due = nextDue(dto.lastServicedAt ?? null, dto.serviceIntervalDays);
    return this.prisma.equipment.create({
      data: {
        branchId,
        name: dto.name,
        location: dto.location,
        serviceIntervalDays: dto.serviceIntervalDays,
        lastServicedAt: dto.lastServicedAt ? asDate(dto.lastServicedAt) : null,
        nextDueAt: due ? asDate(due) : null,
        notes: dto.notes,
      },
    });
  }

  async retireEquipment(branchId: string, id: string) {
    await this.getEquipment(branchId, id);
    await this.prisma.equipment.update({
      where: { id },
      data: { isActive: false },
    });
    return { ok: true };
  }

  /** Records a service and pushes the next due date forward by the interval. */
  async logService(branchId: string, id: string, dto: ServiceLogDto) {
    const eq = await this.getEquipment(branchId, id);
    const due = nextDue(dto.servicedAt, eq.serviceIntervalDays);
    const [log] = await this.prisma.$transaction([
      this.prisma.serviceLog.create({
        data: {
          equipmentId: id,
          servicedAt: asDate(dto.servicedAt),
          cost: dto.cost,
          note: dto.note,
        },
      }),
      this.prisma.equipment.update({
        where: { id },
        data: {
          // Never move "last serviced" backwards when logging an old visit.
          ...(!eq.lastServicedAt || asDate(dto.servicedAt) >= eq.lastServicedAt
            ? {
                lastServicedAt: asDate(dto.servicedAt),
                nextDueAt: due ? asDate(due) : null,
              }
            : {}),
        },
      }),
    ]);
    return log;
  }

  async listLogs(branchId: string, id: string) {
    await this.getEquipment(branchId, id);
    return this.prisma.serviceLog.findMany({
      where: { equipmentId: id },
      orderBy: { servicedAt: 'desc' },
      take: 100,
    });
  }

  private async getEquipment(branchId: string, id: string) {
    const eq = await this.prisma.equipment.findFirst({
      where: { id, branchId },
    });
    if (!eq) throw new NotFoundException('Equipment not found');
    return eq;
  }

  // --- Documents -----------------------------------------------------------

  listDocuments(branchId: string, category?: string) {
    return this.prisma.document.findMany({
      where: {
        branchId,
        ...(category &&
        ['SOP', 'CONTRACT', 'RECIPE', 'PURCHASE', 'OTHER'].includes(category)
          ? { category: category as DocumentDto['category'] }
          : {}),
      },
      select: { id: true, title: true, category: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });
  }

  async getDocument(branchId: string, id: string) {
    const d = await this.prisma.document.findFirst({
      where: { id, branchId },
      include: {
        files: {
          select: {
            id: true,
            fileName: true,
            mimeType: true,
            size: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!d) throw new NotFoundException('Document not found');
    return d;
  }

  async addDocumentFile(
    branchId: string,
    id: string,
    file: {
      originalname: string;
      mimetype: string;
      size: number;
      buffer: Buffer;
    },
  ) {
    await this.getDocument(branchId, id);
    if (!ATTACHMENT_TYPES.has(file.mimetype))
      throw new BadRequestException(
        'Attach a PDF, image, text, Word or Excel file',
      );
    // The multipart Content-Type is attacker-controlled. Sniff the actual bytes
    // so a .doc/.pdf slot cannot be filled with an HTML page (which is then
    // served back with that declared type). Office/OOXML are zip containers,
    // text/csv are plain text, and pdf/png/jpeg/webp/gif have fixed signatures.
    assertAttachmentSignature(file.buffer, file.mimetype);

    const count = await this.prisma.documentFile.count({
      where: { documentId: id },
    });
    if (count >= 10)
      throw new BadRequestException('A document can hold at most 10 files');
    const created = await this.prisma.documentFile.create({
      data: {
        documentId: id,
        // Strip path separators and control characters from the client name.
        fileName:
          file.originalname
            // eslint-disable-next-line no-control-regex -- control characters are exactly what is being stripped
            .replace(/[\\/\u0000-\u001f"]/g, '_')
            .slice(0, 150) || 'file',
        mimeType: file.mimetype,
        size: file.size,
        data: new Uint8Array(file.buffer),
      },
      select: {
        id: true,
        fileName: true,
        mimeType: true,
        size: true,
        createdAt: true,
      },
    });
    return created;
  }

  async getDocumentFile(branchId: string, id: string, fileId: string) {
    await this.getDocument(branchId, id);
    const f = await this.prisma.documentFile.findFirst({
      where: { id: fileId, documentId: id },
    });
    if (!f) throw new NotFoundException('File not found');
    return f;
  }

  async deleteDocumentFile(branchId: string, id: string, fileId: string) {
    await this.getDocumentFile(branchId, id, fileId);
    await this.prisma.documentFile.delete({ where: { id: fileId } });
    return { ok: true };
  }

  createDocument(branchId: string, dto: DocumentDto) {
    return this.prisma.document.create({ data: { branchId, ...dto } });
  }

  async updateDocument(
    branchId: string,
    id: string,
    dto: Partial<DocumentDto>,
  ) {
    await this.getDocument(branchId, id);
    return this.prisma.document.update({ where: { id }, data: dto });
  }

  async deleteDocument(branchId: string, id: string) {
    await this.getDocument(branchId, id);
    await this.prisma.document.delete({ where: { id } });
    return { ok: true };
  }
}
