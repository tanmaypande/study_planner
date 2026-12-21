// Live query verification script using @neon/realtime/server (seal) and @neon/realtime/client (subscribe).
// Usage: node scripts/realtime-demo.mjs [uid]
import dns from "node:dns";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { createRealtime, rawSql } from "@neon/realtime/server";
import { createRealtimeClient } from "@neon/realtime/client";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
for (const name of [".env.local", ".env"]) {
  try {
    const raw = fs.readFileSync(path.join(__dirname, "..", name), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
      if (!m || process.env[m[1]] !== undefined) continue;
      process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  } catch {}
}

const url = process.env.NEON_REALTIME_URL;
const secret = process.env.NEON_REALTIME_SECRET;
const dbUrl = process.env.DATABASE_URL;
if (!url || !secret || !dbUrl) {
  throw new Error("Missing NEON_REALTIME_URL, NEON_REALTIME_SECRET, or DATABASE_URL in .env / .env.local");
}
const db = decodeURIComponent(new URL(dbUrl).pathname.replace(/^\//, "")) || "neondb";
const demoUid = process.argv[2] || "realtime-demo";

// Fallback DNS lookup only if the local OS resolver hasn't cached the brand-new Neon host yet.
const resolver = new dns.Resolver();
resolver.setServers(["8.8.8.8", "1.1.1.1"]);
function fallbackLookup(hostname, opts, cb) {
  dns.lookup(hostname, opts, (err, addr, family) => {
    if (!err) return cb(null, addr, family);
    resolver.resolve4(hostname, (rErr, addrs) => {
      if (rErr || !addrs?.length) return cb(err);
      if (opts && opts.all) return cb(null, addrs.map((a) => ({ address: a, family: 4 })));
      return cb(null, addrs[0], 4);
    });
  });
}
class NodeRealtimeWS extends WebSocket {
  constructor(wsUrl, protocols) {
    super(wsUrl, protocols, { lookup: fallbackLookup });
  }
}

const realtime = createRealtime({ secret, db });
const query = rawSql(
  "SELECT id, uid, body, created_at FROM study_live_notes WHERE uid = $1 ORDER BY id DESC LIMIT 20",
  [demoUid]
);
const sealed = await realtime.seal({ query });
console.log("Sealed query:", {
  expiresAt: new Date(sealed.expiresAt).toISOString(),
  queryFingerprint: sealed.queryFingerprint,
});

const client = createRealtimeClient({
  url,
  webSocketFactory: (wsUrl, protocols) => new WebSocket(wsUrl, protocols, { lookup: fallbackLookup }),
});
const sub = client.subscribe(sealed);

await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("Timed out waiting for live note")), 25000);
  let sawInitial = false;
  sub.onStateChange((state) => {
    console.log("State:", state.status, state.error?.message || "");
    if (state.status === "error") {
      clearTimeout(timer);
      reject(new Error(`Subscription error: ${state.error?.code || ""} ${state.error?.message || ""}`));
    }
  });
  sub.onChange((snapshot) => {
    if (snapshot.status === "live" && !sawInitial) {
      sawInitial = true;
      console.log("Initial snapshot received:", snapshot.data?.length ?? 0, "row(s)");
      if (snapshot.data?.length) {
        console.log("LIVE ROWS:", JSON.stringify(snapshot.data));
      }
    } else if (snapshot.status === "live" && snapshot.data?.length) {
      console.log("LIVE UPDATE RECEIVED:", JSON.stringify(snapshot.data));
      clearTimeout(timer);
      resolve();
    }
  });
});

sub.unsubscribe();
client.close();
