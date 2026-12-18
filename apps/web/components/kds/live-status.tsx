"use client";

import { useI18n } from "@/lib/i18n/context";
import { Volume2, VolumeX, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNotificationMute } from "@/hooks/use-notification-mute";
import { playNotificationFeedback } from "@/lib/notification-feedback";
import { unlockAudio, useAudioUnlocked } from "@/lib/audio-unlock";
import { useRealtimeState } from "@/lib/realtime-status";

// Two things a kitchen screen has to be honest about: whether live updates
// are flowing, and whether it is actually allowed to make noise. A browser
// blocks sound until the page is touched, so an untouched screen says so and
// offers one tap to turn it on instead of silently missing every new ticket.
export function LiveStatus() {
  const { t } = useI18n();
  const state = useRealtimeState();
  const unlocked = useAudioUnlocked();
  const [muted, toggleMute] = useNotificationMute();

  return (
    <div className="flex flex-col gap-2">
      {state === "offline" && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
          {t("Live updates are paused - reconnecting. Tickets may be out of date. On a phone, status changes are saved on this phone and sent when the connection is back; printing and rejecting still need a connection.")}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!muted && !unlocked && (
          <Button
            type="button"
            className="h-11"
            onClick={() => {
              void unlockAudio().then((ok) => ok && playNotificationFeedback());
            }}
          >
            <Volume2 className="h-4 w-4" aria-hidden />
            {t("Tap to turn on new-ticket sound")}
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          className="h-11"
          aria-pressed={muted}
          onClick={toggleMute}
          title={t("Per-device setting")}
        >
          {muted ? <VolumeX className="h-4 w-4" aria-hidden /> : <Volume2 className="h-4 w-4" aria-hidden />}
          {muted ? t("Sound off") : t("Sound on")}
        </Button>
      </div>
    </div>
  );
}
