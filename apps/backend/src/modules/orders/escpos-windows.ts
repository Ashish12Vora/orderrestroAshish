// Windows USB printing through the print spooler. OrderRestro's USB
// transport (escpos-usb.ts) is Linux-only (usblp + libusb); on Windows the
// installed printer driver owns the USB device, so raw libusb writes cannot
// reach it. The supported Windows path is the spooler itself: OpenPrinter /
// WritePrinter with RAW datatype sends ESC/POS bytes straight to the queue,
// the same door every Windows POS app (including Petpooja) prints through.
//
// No native dependency: bytes go to a temp file and a generated PowerShell
// script (constant text; printer name and file path arrive via environment
// variables, never interpolated into the script) calls winspool.drv.
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PrinterNotFoundError } from './escpos-usb';

const LIST_TIMEOUT_MS = 8_000;
const SEND_TIMEOUT_MS = 20_000;

function runPowerShell(
  script: string,
  env: Record<string, string>,
  timeoutMs: number,
): Promise<{ stdout: string }> {
  // Run via a temp .ps1 file (-File): piping a multi-line script through
  // stdin (-Command -) proved unreliable for the here-string based spooler
  // script. Scripts are constant ASCII built in this module; runtime values
  // (printer name, data path) arrive via environment variables only.
  const scriptFile = path.join(
    os.tmpdir(),
    `orderrestro-ps-${process.pid}-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}.ps1`,
  );
  const run = () =>
    new Promise<{ stdout: string }>((resolve, reject) => {
      execFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          scriptFile,
        ],
        {
          timeout: timeoutMs,
          windowsHide: true,
          env: { ...process.env, ...env },
        },
        (err, stdout, stderr) => {
          if (err) {
            const wrapped = new Error(err.message || 'PowerShell failed');
            (wrapped as Error & { stderr?: string }).stderr =
              stderr?.toString();
            reject(wrapped);
            return;
          }
          resolve({ stdout: stdout.toString() });
        },
      );
    });
  return fs.promises
    .writeFile(scriptFile, script, 'utf8')
    .then(run)
    .finally(() => fs.promises.unlink(scriptFile).catch(() => {}));
}

/** Names of the printers installed on this Windows machine (never throws). */
export async function listWindowsPrinters(): Promise<string[]> {
  if (process.platform !== 'win32') return [];
  try {
    const { stdout } = await runPowerShell(
      'Get-Printer | ForEach-Object { $_.Name } | ConvertTo-Json -Compress',
      {},
      LIST_TIMEOUT_MS,
    );
    const parsed: unknown = JSON.parse(stdout.trim() || '[]');
    if (typeof parsed === 'string') return parsed ? [parsed] : [];
    if (Array.isArray(parsed))
      return parsed.filter((n): n is string => typeof n === 'string');
    return [];
  } catch {
    return [];
  }
}

interface WindowsPrinterQueue {
  name: string;
  port: string;
}

/** Installed queues with their ports (never throws). */
export async function listWindowsPrinterQueues(): Promise<
  WindowsPrinterQueue[]
> {
  if (process.platform !== 'win32') return [];
  try {
    const { stdout } = await runPowerShell(
      'Get-Printer | Select-Object Name, PortName | ConvertTo-Json -Compress',
      {},
      LIST_TIMEOUT_MS,
    );
    const parsed: unknown = JSON.parse(stdout.trim() || '[]');
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    return rows
      .filter(
        (r): r is { Name: string; PortName: string } =>
          typeof r === 'object' &&
          r !== null &&
          typeof (r as { Name?: unknown }).Name === 'string',
      )
      .map((r) => ({
        name: r.Name,
        port: typeof r.PortName === 'string' ? r.PortName : '',
      }));
  } catch {
    return [];
  }
}

/**
 * Pick the queue to print to: the configured name when it exists, else a
 * USB-attached POS/thermal queue (the same physical printer may also have
 * stale IP queues, e.g. "POS-X Thermal Printer #1" on an old address), else
 * any POS/thermal-looking queue, else the first installed printer.
 */
export function pickWindowsPrinter(
  queues: WindowsPrinterQueue[],
  configuredName?: string | null,
): string | null {
  if (queues.length === 0) return null;
  if (configuredName && queues.some((q) => q.name === configuredName)) {
    return configuredName;
  }
  const posLike = queues.filter((q) =>
    /pos|thermal|receipt|80mm/i.test(q.name),
  );
  const usbPos = posLike.find((q) => /^usb/i.test(q.port));
  return usbPos?.name ?? posLike[0]?.name ?? queues[0].name;
}

export async function resolveWindowsPrinter(
  configuredName?: string | null,
): Promise<string | null> {
  return pickWindowsPrinter(await listWindowsPrinterQueues(), configuredName);
}

const SPOOLER_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class RawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DOCINFO {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDatatype;
  }
  [DllImport("winspool.Drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode, ExactSpelling = true)]
  public static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, IntPtr pDefault);
  [DllImport("winspool.Drv", EntryPoint = "ClosePrinter", SetLastError = true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode, ExactSpelling = true)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, Int32 level, [In] DOCINFO dwDocInfo);
  [DllImport("winspool.Drv", EntryPoint = "EndDocPrinter", SetLastError = true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint = "StartPagePrinter", SetLastError = true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint = "EndPagePrinter", SetLastError = true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.Drv", EntryPoint = "WritePrinter", SetLastError = true)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, Int32 dwCount, out Int32 dwWritten);
}
"@
$ErrorActionPreference = 'Stop'
$name = $env:ORDERRESTRO_PRINTER_NAME
$file = $env:ORDERRESTRO_ESC_POS_FILE
$bytes = [IO.File]::ReadAllBytes($file)
$handle = [IntPtr]::Zero
if (-not [RawPrinter]::OpenPrinter($name, [ref]$handle, [IntPtr]::Zero)) {
  Write-Output "OPEN_FAILED:$([Runtime.InteropServices.Marshal]::GetLastWin32Error())"
  exit 2
}
try {
  $doc = New-Object RawPrinter+DOCINFO
  $doc.pDocName = 'OrderRestro'
  $doc.pOutputFile = $null
  $doc.pDatatype = 'RAW'
  if (-not [RawPrinter]::StartDocPrinter($handle, 1, $doc)) { throw "StartDocPrinter failed ($([Runtime.InteropServices.Marshal]::GetLastWin32Error()))" }
  try {
    if (-not [RawPrinter]::StartPagePrinter($handle)) { throw "StartPagePrinter failed ($([Runtime.InteropServices.Marshal]::GetLastWin32Error()))" }
    try {
      $ptr = [Runtime.InteropServices.Marshal]::AllocHGlobal($bytes.Length)
      try {
        [Runtime.InteropServices.Marshal]::Copy($bytes, 0, $ptr, $bytes.Length)
        $written = 0
        if (-not [RawPrinter]::WritePrinter($handle, $ptr, $bytes.Length, [ref]$written)) { throw "WritePrinter failed ($([Runtime.InteropServices.Marshal]::GetLastWin32Error()))" }
        if ($written -ne $bytes.Length) { throw "Short write: $written of $($bytes.Length) bytes" }
      } finally {
        [Runtime.InteropServices.Marshal]::FreeHGlobal($ptr)
      }
    } finally {
      [void][RawPrinter]::EndPagePrinter($handle)
    }
  } finally {
    [void][RawPrinter]::EndDocPrinter($handle)
  }
} finally {
  [void][RawPrinter]::ClosePrinter($handle)
}
Write-Output 'OK'
`;

/**
 * Send raw ESC/POS bytes to a Windows printer queue through the spooler.
 * Throws PrinterNotFoundError when the queue cannot be opened.
 */
export async function sendViaWindowsSpooler(
  buffer: Buffer,
  printerName?: string | null,
): Promise<void> {
  const target = await resolveWindowsPrinter(printerName);
  if (!target) {
    throw new PrinterNotFoundError(
      'No Windows printer found. Check the thermal printer is installed (Settings app > Bluetooth & devices > Printers) and switched on.',
    );
  }
  const stamp = `${process.pid}-${Date.now()}`;
  const dataFile = path.join(os.tmpdir(), `orderrestro-escpos-${stamp}.bin`);
  try {
    await fs.promises.writeFile(dataFile, buffer);
    let stdout: string;
    try {
      ({ stdout } = await runPowerShell(
        SPOOLER_SCRIPT,
        {
          ORDERRESTRO_PRINTER_NAME: target,
          ORDERRESTRO_ESC_POS_FILE: dataFile,
        },
        SEND_TIMEOUT_MS,
      ));
    } catch (err) {
      const e = err as NodeJS.ErrnoException & { stderr?: string };
      throw new Error(
        `Windows spooler print failed: ${e.stderr?.trim() || e.message}`,
      );
    }
    if (stdout.includes('OPEN_FAILED')) {
      throw new PrinterNotFoundError(
        `Windows printer "${target}" could not be opened. Check it is switched on, has paper, and is not showing an offline/error state.`,
      );
    }
    if (!stdout.includes('OK')) {
      throw new Error(
        `Windows spooler print failed: ${stdout.trim() || 'no response'}`,
      );
    }
  } finally {
    await fs.promises.unlink(dataFile).catch(() => {});
  }
}
