// Picks the transport for a branch's thermal printer: USB attached to the
// machine running the backend (Linux usblp/libusb, or the Windows spooler
// on win32 where the installed driver owns the USB device), or a network
// printer over raw TCP.
import { sendViaNetwork } from './escpos-network';
import { PrinterNotFoundError, sendRaw } from './escpos-usb';
import { sendViaWindowsSpooler } from './escpos-windows';

export interface BranchPrinterTarget {
  printerConnection: string;
  printerHost: string | null;
  printerPort: number;
  printerName?: string | null;
}

export async function sendToBranchPrinter(
  branch: BranchPrinterTarget,
  buffer: Buffer,
): Promise<void> {
  if (branch.printerConnection === 'NETWORK') {
    if (!branch.printerHost) {
      throw new PrinterNotFoundError(
        'Network printing is selected but no printer address is set - add it in Settings > Printer',
      );
    }
    return sendViaNetwork(
      { host: branch.printerHost, port: branch.printerPort },
      buffer,
    );
  }
  // USB. On Windows the vendor driver claims the device, so libusb/usblp
  // cannot reach it — print through the Windows spooler instead.
  if (process.platform === 'win32') {
    return sendViaWindowsSpooler(buffer, branch.printerName);
  }
  return sendRaw(buffer);
}
