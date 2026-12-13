// Attachment uploads: the multipart Content-Type is client-supplied, so the
// bytes must match it. These pin the sniffing that closes the "upload an HTML
// page in a .pdf slot" path (the download endpoint echoes the stored MIME).

import { BadRequestException } from '@nestjs/common';
import { assertAttachmentSignature } from './operations.service';

const pdf = () => Buffer.from('%PDF-1.7\n%âãÏÓ\n', 'latin1');
const png = () => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const zip = () => Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]);

describe('assertAttachmentSignature', () => {
  it('accepts a real PDF as application/pdf', () => {
    expect(() =>
      assertAttachmentSignature(pdf(), 'application/pdf'),
    ).not.toThrow();
  });

  it('rejects an HTML page declared as a PDF', () => {
    expect(() =>
      assertAttachmentSignature(
        Buffer.from('<html><script>'),
        'application/pdf',
      ),
    ).toThrow(BadRequestException);
  });

  it('accepts a real PNG as image/png and rejects a PDF in that slot', () => {
    expect(() => assertAttachmentSignature(png(), 'image/png')).not.toThrow();
    expect(() => assertAttachmentSignature(pdf(), 'image/png')).toThrow(
      BadRequestException,
    );
  });

  it('accepts a zip container as docx/xlsx', () => {
    expect(() =>
      assertAttachmentSignature(
        zip(),
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ),
    ).not.toThrow();
  });

  it('lets plain text through but blocks an HTML/SVG payload in a text slot', () => {
    expect(() =>
      assertAttachmentSignature(Buffer.from('name,qty\nbun,10\n'), 'text/csv'),
    ).not.toThrow();
    expect(() =>
      assertAttachmentSignature(
        Buffer.from('  <svg onload=alert(1)>'),
        'text/plain',
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      assertAttachmentSignature(
        Buffer.from('<!DOCTYPE html><html>'),
        'text/csv',
      ),
    ).toThrow(BadRequestException);
  });
});
