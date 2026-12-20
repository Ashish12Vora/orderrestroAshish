// Per-kiosk web app manifest so the browser's "Add to Home screen" / install
// creates a shortcut that opens THIS kiosk URL full-screen in whatever orientation the tablet or panel is mounted. It
// is a PWA/browser shortcut only: there is no APK and no Play Store listing.

const TOKEN = /^[a-f0-9]{32}$/;

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN.test(token)) return new Response("Not found", { status: 404 });
  const base = `/kiosk/${token}`;
  const manifest = {
    id: base,
    name: "Self-order kiosk",
    short_name: "Self-order kiosk",
    description: "Self-service ordering for guests",
    start_url: base,
    scope: `${base}`,
    display: "fullscreen",
    display_override: ["fullscreen", "standalone", "minimal-ui"],
    orientation: "any",
    background_color: "#fbf9f8",
    theme_color: "#6D4AFF",
    lang: "en",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "no-cache",
    },
  });
}
