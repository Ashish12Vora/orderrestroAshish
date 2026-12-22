package com.nodedr.orderrestro;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Remembers which restaurant server this phone talks to. OrderRestro is
 * self-hosted, so the address is typed (or scanned) once and the app then opens
 * that server's own web app.
 *
 * Like Immich, a restaurant can save two addresses for the same server: a local
 * one (the computer on the restaurant WiFi, works with no internet) and an online
 * one (https address that works from anywhere). At launch, and whenever the
 * network changes, the app uses the local address if it answers and the online
 * address otherwise. The choice is applied the next time the screen is created,
 * which is why connect() and forget() recreate the activity.
 */
@CapacitorPlugin(name = "ServerLink")
public class ServerLinkPlugin extends Plugin {

    static final String PREFS = "orderrestro";
    static final String KEY_LOCAL = "localUrl";
    static final String KEY_EXTERNAL = "externalUrl";
    static final String KEY_ACTIVE = "serverUrl"; // the address in use right now (also the pre-1.16 single address)
    static final String KEY_LAST_LOCAL = "lastLocalUrl";
    static final String KEY_LAST_EXTERNAL = "lastExternalUrl";
    static final String KEY_MODE = "mode"; // "app" (the restaurant's web app) or "standalone" (the POS inside this app)
    static final String KEY_SERVER_KEY = "serverKey"; // public key of the paired server
    static final String KEY_MISMATCH = "identityMismatch"; // address that answered but was not that server

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Which half of the app opens at start: "app" or "standalone". */
    static String mode(Context ctx) {
        return prefs(ctx).getString(KEY_MODE, "app");
    }

    /** True for addresses that only work on the restaurant network. */
    static boolean isLocalAddress(String url) {
        try {
            java.net.URI u = java.net.URI.create(url);
            String h = u.getHost() == null ? "" : u.getHost().toLowerCase();
            return h.matches("(10|127)\\..*|192\\.168\\..*|172\\.(1[6-9]|2\\d|3[01])\\..*|169\\.254\\..*")
                || h.endsWith(".local") || h.endsWith(".lan") || (!h.isEmpty() && !h.contains("."));
        } catch (Exception e) {
            return false;
        }
    }

    private static String str(SharedPreferences p, String k) {
        String v = p.getString(k, null);
        return v == null ? "" : v;
    }

    /** Saved local address; an address saved by an older version is sorted into local or online. */
    static String local(Context ctx) {
        SharedPreferences p = prefs(ctx);
        String v = str(p, KEY_LOCAL);
        if (v.isEmpty() && str(p, KEY_EXTERNAL).isEmpty() && isLocalAddress(str(p, KEY_ACTIVE))) return str(p, KEY_ACTIVE);
        return v;
    }

    static String external(Context ctx) {
        SharedPreferences p = prefs(ctx);
        String v = str(p, KEY_EXTERNAL);
        String old = str(p, KEY_ACTIVE);
        if (v.isEmpty() && str(p, KEY_LOCAL).isEmpty() && !old.isEmpty() && !isLocalAddress(old)) return old;
        return v;
    }

    /** The address chosen last time (no network access). Empty when not connected. */
    static String saved(Context ctx) {
        String a = str(prefs(ctx), KEY_ACTIVE);
        if (!a.isEmpty()) return a;
        String l = local(ctx);
        return l.isEmpty() ? external(ctx) : l;
    }

    /** Does an OrderRestro server answer at this address within a moment? */
    static boolean reachable(String base) {
        java.net.HttpURLConnection c = null;
        try {
            c = (java.net.HttpURLConnection) new java.net.URL(base + "/api/v1/auth/setup-status").openConnection();
            c.setConnectTimeout(1500);
            c.setReadTimeout(1500);
            return c.getResponseCode() == 200;
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /**
     * False only when a plain-http address answers as an OrderRestro server that
     * is NOT the one this phone was paired with (another machine on the same
     * private address on a different network). https is already authenticated by
     * TLS, and an address that does not answer is left to the offline page.
     * A phone paired before this existed remembers the first key it sees.
     */
    static boolean sameServer(Context ctx, String base) {
        if (!base.startsWith("http://")) return true;
        String pinned = str(prefs(ctx), KEY_SERVER_KEY);
        java.net.HttpURLConnection c = null;
        try {
            byte[] random = new byte[18];
            new java.security.SecureRandom().nextBytes(random);
            String nonce = android.util.Base64.encodeToString(random, android.util.Base64.URL_SAFE | android.util.Base64.NO_WRAP);
            c = (java.net.HttpURLConnection) new java.net.URL(base + "/api/v1/auth/identity?nonce=" + nonce).openConnection();
            c.setConnectTimeout(1500);
            c.setReadTimeout(1500);
            c.setInstanceFollowRedirects(false);
            int code = c.getResponseCode();
            // A server older than this check answers 404. Fine until a key has been seen.
            if (code != 200) return pinned.isEmpty() || !reachable(base);
            java.io.ByteArrayOutputStream body = new java.io.ByteArrayOutputStream();
            try (java.io.InputStream in = c.getInputStream()) {
                byte[] buf = new byte[1024];
                for (int n; (n = in.read(buf)) > 0 && body.size() < 8192; ) body.write(buf, 0, n);
            }
            org.json.JSONObject id = new org.json.JSONObject(body.toString("UTF-8"));
            String key = id.getString("publicKey");
            if (!pinned.isEmpty() && !pinned.equals(key)) return false;
            java.security.Signature v = java.security.Signature.getInstance("SHA256withECDSA");
            v.initVerify(java.security.KeyFactory.getInstance("EC").generatePublic(
                new java.security.spec.X509EncodedKeySpec(android.util.Base64.decode(key, android.util.Base64.DEFAULT))));
            v.update(("orderrestro-identity:" + nonce).getBytes("UTF-8"));
            if (!v.verify(android.util.Base64.decode(id.getString("signature"), android.util.Base64.DEFAULT))) return false;
            if (pinned.isEmpty()) prefs(ctx).edit().putString(KEY_SERVER_KEY, key).apply();
            return true;
        } catch (Exception e) {
            return pinned.isEmpty() || !reachable(base);
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** True when the phone is only on mobile data, where a local address cannot answer. */
    private static boolean onlyMobileData(Context ctx) {
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            android.net.NetworkCapabilities caps = cm.getNetworkCapabilities(cm.getActiveNetwork());
            if (caps == null) return false;
            return caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR)
                && !caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)
                && !caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET)
                && !caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN);
        } catch (Throwable t) {
            return false;
        }
    }

    /**
     * Which saved address to use now: local if it answers, else online. With one
     * saved address there is nothing to decide. Blocks for at most about 2 seconds,
     * so call it off the main thread or at start-up behind the splash screen.
     */
    static String resolve(Context ctx) {
        final String l = local(ctx);
        final String e = external(ctx);
        final String[] pick = { "" };
        final boolean[] impostor = { false };
        Thread t = new Thread(() -> {
            boolean both = !l.isEmpty() && !e.isEmpty();
            if (both && (onlyMobileData(ctx) || !reachable(l))) pick[0] = e;
            else pick[0] = l.isEmpty() ? e : l;
            if (!pick[0].isEmpty() && !sameServer(ctx, pick[0])) {
                // Fall back to the other address; never open an unknown machine.
                String other = pick[0].equals(l) ? e : l;
                if (!other.isEmpty() && sameServer(ctx, other)) pick[0] = other;
                else impostor[0] = true;
            }
        });
        t.start();
        try {
            t.join(9000);
        } catch (InterruptedException ignored) {}
        if (t.isAlive()) return saved(ctx).startsWith("https://") ? saved(ctx) : "";
        prefs(ctx).edit().putString(KEY_MISMATCH, impostor[0] ? pick[0] : "").apply();
        if (impostor[0]) return "";
        if (!pick[0].isEmpty()) prefs(ctx).edit().putString(KEY_ACTIVE, pick[0]).apply();
        return pick[0];
    }

    /**
     * Looks for OrderRestro servers on the WiFi the phone is on: asks every
     * address of the same /24 network on the usual port. Takes a few seconds and
     * needs nothing from the server, so it finds older versions too.
     */
    @PluginMethod
    public void discover(final PluginCall call) {
        final int port = call.getInt("port", 1995);
        new Thread(() -> {
            JSArray found = new JSArray();
            try {
                java.util.Set<String> prefixes = new java.util.LinkedHashSet<>();
                for (java.net.NetworkInterface nic : java.util.Collections.list(java.net.NetworkInterface.getNetworkInterfaces())) {
                    if (!nic.isUp() || nic.isLoopback() || !(nic.getName().startsWith("wlan") || nic.getName().startsWith("eth") || nic.getName().startsWith("ap"))) continue;
                    for (java.net.InetAddress a : java.util.Collections.list(nic.getInetAddresses())) {
                        if (a instanceof java.net.Inet4Address && a.isSiteLocalAddress()) {
                            String ip = a.getHostAddress();
                            prefixes.add(ip.substring(0, ip.lastIndexOf('.') + 1));
                        }
                    }
                }
                java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(48);
                java.util.List<java.util.concurrent.Future<String>> checks = new java.util.ArrayList<>();
                for (String prefix : prefixes) {
                    for (int host = 1; host < 255; host++) {
                        final String base = "http://" + prefix + host + ":" + port;
                        final String ip = prefix + host;
                        checks.add(pool.submit(() -> {
                            try (java.net.Socket s = new java.net.Socket()) {
                                s.connect(new java.net.InetSocketAddress(ip, port), 500);
                            } catch (Exception e) {
                                return null;
                            }
                            return reachable(base) ? base : null;
                        }));
                    }
                }
                pool.shutdown();
                pool.awaitTermination(20, java.util.concurrent.TimeUnit.SECONDS);
                for (java.util.concurrent.Future<String> f : checks) {
                    if (f.isDone() && f.get() != null) found.put(f.get());
                }
                pool.shutdownNow();
            } catch (Exception ignored) {}
            JSObject r = new JSObject();
            r.put("servers", found);
            call.resolve(r);
        }).start();
    }

    private static final String OFFLINE_MENU = "offline-menu.json";

    private static String get(String url, String cookie) throws java.io.IOException {
        java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
        try {
            c.setConnectTimeout(4000);
            c.setReadTimeout(8000);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Cookie", cookie);
            int code = c.getResponseCode();
            if (code == 401) return "";
            if (code != 200) return null;
            java.io.ByteArrayOutputStream body = new java.io.ByteArrayOutputStream();
            try (java.io.InputStream in = c.getInputStream()) {
                byte[] buf = new byte[16384];
                for (int n; (n = in.read(buf)) > 0 && body.size() < 8_000_000; ) body.write(buf, 0, n);
            }
            return body.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }

    /**
     * While the server answers, keep a copy of the menu the signed-in person may
     * sell from, so the phone can carry on taking orders if the server drops.
     * Signing out removes it. Call off the main thread.
     */
    static void keepOfflineMenu(Context ctx, String server) {
        try {
            java.io.File file = new java.io.File(ctx.getFilesDir(), OFFLINE_MENU);
            if (file.exists() && System.currentTimeMillis() - file.lastModified() < 5 * 60_000) return;
            String cookie = android.webkit.CookieManager.getInstance().getCookie(server);
            if (cookie == null || !sameServer(ctx, server)) {
                if (cookie == null) file.delete();
                return;
            }
            String branches = get(server + "/api/v1/branches", cookie);
            if (branches == null) return;
            if (branches.isEmpty()) {
                file.delete();
                return;
            }
            String branchId = new org.json.JSONArray(branches).getJSONObject(0).getString("id");
            String snapshot = get(server + "/api/v1/mobile/standalone/snapshot?branchId=" + java.net.URLEncoder.encode(branchId, "UTF-8"), cookie);
            if (snapshot == null || snapshot.isEmpty()) return;
            org.json.JSONObject keep = new org.json.JSONObject()
                .put("server", server)
                .put("branchId", branchId)
                .put("at", System.currentTimeMillis())
                .put("snapshot", new org.json.JSONObject(snapshot));
            try (java.io.FileOutputStream out = new java.io.FileOutputStream(file)) {
                out.write(keep.toString().getBytes("UTF-8"));
            }
        } catch (Exception ignored) {
            // No copy this time: the app behaves as before.
        }
    }

    static void forgetOfflineMenu(Context ctx) {
        new java.io.File(ctx.getFilesDir(), OFFLINE_MENU).delete();
    }

    @PluginMethod
    public void offlineMenu(PluginCall call) {
        JSObject r = new JSObject();
        java.io.File file = new java.io.File(getContext().getFilesDir(), OFFLINE_MENU);
        if (file.exists()) {
            try (java.io.FileInputStream in = new java.io.FileInputStream(file)) {
                java.io.ByteArrayOutputStream body = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                for (int n; (n = in.read(buf)) > 0; ) body.write(buf, 0, n);
                r.put("json", body.toString("UTF-8"));
            } catch (java.io.IOException ignored) {}
        }
        call.resolve(r);
    }

    @PluginMethod
    public void current(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences p = prefs(ctx);
        JSObject r = new JSObject();
        String active = saved(ctx);
        r.put("url", active);
        String l = local(ctx);
        String e = external(ctx);
        // After "Change server" the old addresses stay behind so the form can offer them again.
        r.put("localUrl", l.isEmpty() && active.isEmpty() ? str(p, KEY_LAST_LOCAL) : l);
        r.put("externalUrl", e.isEmpty() && active.isEmpty() ? str(p, KEY_LAST_EXTERNAL) : e);
        r.put("mode", active.isEmpty() ? "" : active.equals(l) ? "local" : "online");
        r.put("version", com.nodedr.orderrestro.BuildConfig.VERSION_NAME);
        r.put("startMode", mode(ctx));
        r.put("serverKey", str(p, KEY_SERVER_KEY));
        r.put("identityMismatch", str(p, KEY_MISMATCH));
        call.resolve(r);
    }

    /** Open the app as the restaurant's web app ("app") or as the standalone POS ("standalone"). */
    @PluginMethod
    public void setMode(PluginCall call) {
        String m = call.getString("mode", "app");
        if (!"app".equals(m) && !"standalone".equals(m)) {
            call.reject("Unknown mode");
            return;
        }
        prefs(getContext()).edit().putString(KEY_MODE, m).apply();
        call.resolve();
        getActivity().runOnUiThread(() -> getActivity().recreate());
    }

    /**
     * True only when this build has a Firebase config (google-services.json).
     * Asking the push plugin to register without one crashes the whole app, so
     * the web app checks here first.
     */
    @PluginMethod
    public void pushReady(PluginCall call) {
        boolean ready = false;
        try {
            Class<?> app = Class.forName("com.google.firebase.FirebaseApp");
            Object apps = app.getMethod("getApps", Context.class).invoke(null, getContext());
            ready = apps instanceof java.util.List && !((java.util.List<?>) apps).isEmpty();
        } catch (Throwable ignored) {
            ready = false;
        }
        JSObject r = new JSObject();
        r.put("ready", ready);
        call.resolve(r);
    }

    private static boolean validUrl(String u) {
        return u != null && (u.startsWith("http://") || u.startsWith("https://"));
    }

    /** Save the addresses: {localUrl?, externalUrl?} (a single {url} from older callers also works). */
    @PluginMethod
    public void connect(PluginCall call) {
        String l = call.getString("localUrl", "");
        String e = call.getString("externalUrl", "");
        String one = call.getString("url", "");
        if (l.isEmpty() && e.isEmpty() && !one.isEmpty()) {
            if (isLocalAddress(one)) l = one;
            else e = one;
        }
        if ((l.isEmpty() && e.isEmpty()) || (!l.isEmpty() && !validUrl(l)) || (!e.isEmpty() && !validUrl(e))) {
            call.reject("Enter a full address such as http://192.168.1.20:1995");
            return;
        }
        prefs(getContext()).edit()
            .remove(KEY_SERVER_KEY)
            .remove(KEY_MISMATCH)
            .putString(KEY_LOCAL, l)
            .putString(KEY_EXTERNAL, e)
            .putString(KEY_ACTIVE, l.isEmpty() ? e : l) // resolve() refines this when the screen is created
            .apply();
        call.resolve();
        getActivity().runOnUiThread(() -> getActivity().recreate());
    }

    @PluginMethod
    public void forget(PluginCall call) {
        forgetAll(getContext());
        call.resolve();
        getActivity().runOnUiThread(() -> getActivity().recreate());
    }

    static void forgetAll(Context ctx) {
        forgetOfflineMenu(ctx);
        SharedPreferences p = prefs(ctx);
        String l = local(ctx);
        String e = external(ctx);
        p.edit()
            .putString(KEY_LAST_LOCAL, l)
            .putString(KEY_LAST_EXTERNAL, e)
            .remove(KEY_LOCAL)
            .remove(KEY_EXTERNAL)
            .remove(KEY_ACTIVE)
            .remove(KEY_SERVER_KEY)
            .remove(KEY_MISMATCH)
            .apply();
    }
}
