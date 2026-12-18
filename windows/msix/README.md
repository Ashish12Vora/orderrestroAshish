# OrderRestro for Windows

A native Windows client for OrderRestro, packaged as MSIX. It is a WinForms shell around WebView2 that shows the same web interface as the server. It is not Electron and bundles no Chromium.

Install it from the [Microsoft Store](https://apps.microsoft.com/detail/9NRG9BVFCMN5), or run `winget install --id 9NRG9BVFCMN5 --source msstore`.

## Two ways to use it

On first launch you choose how the app works (`Launcher/FirstRunChoiceForm.cs`).

**Start on this computer (embedded mode).** The package carries the server runtime. `ServerSupervisor.cs` starts PostgreSQL, the backend and the web app as hidden child processes, applies migrations and opens the interface when it is ready. Data lives under `%LOCALAPPDATA%\OrderRestro`. It works without internet. Other devices on the network can connect while this PC keeps the app running.

**Connect to my existing server (client mode).** Enter the address of a running OrderRestro server and the app opens it, like a browser without the address bar. The server must be reachable. Embedded and client mode keep separate data, and switching between them never merges, uploads or deletes anything.

**Printing** uses the standard Windows print dialog through `window.print()` (`apps/web/lib/print.ts`). Receipts go through the Windows print spooler and the driver installed for your printer, whether it is connected by USB, Bluetooth or the network. The direct-USB ESC/POS path (`apps/backend/src/modules/orders/escpos-usb.ts`) belongs to the backend and applies to Linux hosts only.

## Server sync

**File → Server sync…** opens **Settings → Server Sync**. Point it at a central OrderRestro server started with `SYNC_API_KEY=<long random key>` and this PC syncs in both directions. Edits made offline are queued and uploaded when the server is reachable, and the newest edit to a row wins. The first sync either replaces this PC's data with the server's (for a new PC) or merges both. Both sides must run the same app version. The VERI*FACTU invoice chain is hash-chained per installation and is never synced.

## Security model

The app declares two capabilities:

| Capability | Purpose |
|---|---|
| `internetClient` | Reach the restaurant's OrderRestro server by LAN address, hostname, or a VPN or Tailscale address. |
| `runFullTrust` | Required by every Win32-model desktop app packaged for the Store. It is not elevation. |

`runFullTrust` does not request UAC and does not grant administrator rights. The app runs as the current standard user (`app.manifest` sets `requestedExecutionLevel="asInvoker"`). It declares no device, USB, Bluetooth, `broadFileSystemAccess` or `documentsLibrary` capability, and `validate-msix.ps1` fails the build if any are added.

WinForms was chosen for the smallest dependency footprint for a single-window WebView2 shell. It needs no Windows App SDK or WinUI runtime.

## Project layout

```
windows/msix/
  README.md                   This file
  AppxManifest.xml            MSIX identity, capabilities and tiles
  build-windows-msix.ps1      Publish, stage, pack, sign (optional), install (optional)
  validate-msix.ps1           Structural checks on a built .msix
  Assets/                     Tile icons, splash screen and app.ico
  Launcher/
    Launcher.csproj           Self-contained WinForms publish
    app.manifest              asInvoker execution level, per-monitor DPI
    Program.cs                Entry point and single-instance guard
    MainForm.cs               WebView2 host and menu
    ServerSettingsForm.cs     First-run and change-server dialog
    AppConfig.cs              Per-user server URL under %LOCALAPPDATA%\OrderRestro
    TrayIcon.cs               Embedded-mode tray icon
    ServerSupervisor.cs       Embedded-mode server lifecycle
    ServerPaths.cs            Embedded-mode data layout
```

## Build

You need Windows with the .NET 8 SDK and the Windows 10/11 SDK (`makeappx.exe` and `signtool.exe`, available from a Developer PowerShell for Visual Studio).

```powershell
cd windows/msix
./build-windows-msix.ps1                                  # unsigned build for CI and inspection
./build-windows-msix.ps1 -SelfSignedTest -InstallLocally  # local install round trip
./validate-msix.ps1                                       # structural checks
```

From the repository root, `npm run build-windows-msix` runs both scripts.

## Continuous integration

`.github/workflows/windows-msix.yml` runs on a `windows-latest` GitHub Actions runner for every push or pull request that touches `windows/`. It:

1. Publishes the WinForms project and packs a real `.msix` with `makeappx`.
2. Runs the structural and capability checks in `validate-msix.ps1`.
3. Installs the package with `Add-AppxPackage` using a self-signed test certificate whose subject is read from the manifest identity, then confirms registration with `Get-AppxPackage`.
4. Upgrades in place from 1.0.0.0 to 1.0.0.1 and confirms the new version is registered and a pre-existing `%LOCALAPPDATA%\OrderRestro\config.json` survives byte for byte.
5. Runs the Windows App Certification Kit (`appcert.exe`) against the installed package. The only item reported is *Program inventory*, which is expected for Desktop Bridge apps because they do not register a classic "Programs and Features" entry.
6. Uninstalls the package.

## Single-instance protection

In embedded mode, closing the window minimizes the app to the tray so the server stays available to other devices. To prevent a second launch from colliding with the running server, `Program.cs` takes a named per-user mutex (`Local\NodedrOrderRestro_SingleInstance_...`). A second launch signals the first instance through a named `EventWaitHandle`, which brings its window to the front, and exits.

## Uninstalling

Windows runs no app code when an MSIX package is removed, and it deletes only the package's own `LocalState` folder. OrderRestro keeps its data in `%LOCALAPPDATA%\OrderRestro` instead, so that configuration, the WebView2 profile, logs, the PostgreSQL data directory and uploads survive an in-place upgrade.

For a complete removal, use **File → Remove All Local Data & Uninstall…** (also in the tray menu in embedded mode). It stops the embedded server, deletes the data folder after you confirm, and opens **Settings → Apps** so you can uninstall *Nodedr OrderRestro*. Doing both leaves nothing behind.

## Microsoft Store

The package identity is `NODEDRINFOTECHLIMITED.NodedrOrderRestro` (Store ID `9NRG9BVFCMN5`), published by NODEDR INFOTECH LIMITED. The Store signs packages on ingestion, so no signing certificate is needed for Store distribution. The `-SelfSignedTest` certificate is for development and CI only. Direct sideloading outside the Store needs a code-signing certificate from a CA that the target machines trust.

`build-windows-msix.ps1` also writes `out/OrderRestro_<version>_x64.msixupload`, the file Partner Center accepts under *Packages*. It is built before the test signature is applied. CI uploads it with the `OrderRestro-embedded-server-msix-<sha>` artifact.

Release checklist:

1. Raise `Identity/@Version` in `AppxManifest.xml` and `<Version>` in `Launcher/Launcher.csproj` together. The Store rejects a version it has already seen, and the last digit stays `0` for Store packages.
2. Build with `-IncludeEmbeddedServer` for the "Start on this computer" edition.
3. Install on a Windows 10/11 machine and walk through first run, a sale, closing and relaunching, and Exit.
4. Run the Windows App Certification Kit in an interactive session.
5. In Partner Center, note that the app declares only `internetClient` and `runFullTrust`, requests no administrator rights, installs no service, and writes only under `%LOCALAPPDATA%\OrderRestro`.

Partner Center shows the notice *"restricted capabilities require approval: runFullTrust"* for every Desktop Bridge app. It is a warning, not a rejection, and it does not block the upload. If the submission form has a *Notes for certification* field, state that the app is a WebView2 desktop client that needs `runFullTrust` only because it is a Win32 app under Desktop Bridge, with no elevation and no other restricted capability.
