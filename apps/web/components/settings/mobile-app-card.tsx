"use client";

import { useI18n } from "@/lib/i18n/context";
import { Smartphone } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";

const noop = () => () => undefined;
const origin = () => window.location.origin;

/**
 * Settings > Mobile app. The QR holds this server's address: staff and riders
 * open the OrderRestro app, tap Scan QR code, then sign in as usual.
 */
export function MobileAppCard() {
  const { t } = useI18n();
  const here = useSyncExternalStore(noop, origin, () => "");
  const onThisComputer = /localhost|127\.0\.0\.1/.test(here);
  const [server, setServer] = useState<{ lan: string[]; push: boolean | null }>({ lan: [], push: null });
  useEffect(() => {
    let live = true;
    Promise.all([
      api.get<{ addresses: string[] }>("/v1/mobile/lan-addresses").catch(() => ({ addresses: [] })),
      api.get<{ push: boolean }>("/v1/mobile/config").catch(() => ({ push: null })),
    ]).then(([lan, config]) => live && setServer({ lan: lan.addresses, push: config.push }));
    return () => {
      live = false;
    };
  }, []);
  const [chosen, setChosen] = useState("");
  // "localhost" means nothing to a phone: offer this computer's network address instead.
  const url = onThisComputer ? chosen || server.lan[0] || here : here;
  const local = /localhost|127\.0\.0\.1/.test(url);
  // Opened over https: the same code can also hand the phone the faster WiFi address.
  const [both, setBoth] = useState(false);
  const canCombine = url.startsWith("https://") && server.lan.length > 0;
  const code = both && canCombine ? `${url}/#local=${encodeURIComponent(server.lan[0])}` : url;
  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-6">
      <div className="flex items-center gap-2">
        <Smartphone className="h-[18px] w-[18px] text-muted-foreground" aria-hidden />
        <h2 className="text-[18px] font-medium text-foreground">{t("Mobile app")}</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        {t("Staff and delivery riders can use OrderRestro on Android and iPhone. Install the app, tap Scan QR code and sign in with the same login as here. Riders sign in with their phone number.")}
      </p>
      {server.push === false && (
        <p className="text-sm text-muted-foreground">
          {t("Alerts while the app is closed are off: they need a self-built app with your own Firebase project. Alerts still arrive while the app is open.")}
        </p>
      )}
      {url && (
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
          <div className="rounded-xl border bg-white p-3">
            <QRCodeSVG value={code} size={148} level="M" marginSize={0} />
          </div>
          <div className="text-sm">
            <p className="text-muted-foreground">{t("Server address")}</p>
            <p className="break-all font-mono text-foreground">{url}</p>
            {canCombine && (
              <label className="mt-2 flex min-h-11 items-center gap-2 text-foreground">
                <input type="checkbox" checked={both} onChange={(e) => setBoth(e.target.checked)} />
                {t("Add the WiFi address to the code (needs app 1.55 or newer)")}
              </label>
            )}
            {onThisComputer && server.lan.length > 1 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {server.lan.map((address) => (
                  <button
                    key={address}
                    type="button"
                    aria-pressed={address === url}
                    onClick={() => setChosen(address)}
                    className="min-h-11 rounded-lg border px-3 font-mono text-foreground aria-pressed:border-foreground"
                  >
                    {address}
                  </button>
                ))}
              </div>
            )}
            {onThisComputer && !local && (
              <p className="mt-2 text-muted-foreground">
                {t("Phones must be on the same WiFi. If Windows asks about the firewall, allow access on private networks.")}
              </p>
            )}
            {local && (
              <p className="mt-2 text-warning">
                {t("This address only works on this computer. Open Settings from the computer's network address (for example http://192.168.1.20:1995) so phones can reach it.")}
              </p>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
