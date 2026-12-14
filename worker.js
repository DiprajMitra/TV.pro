/**
 * Cloudflare Worker — CORS proxy for IPTV playlists and HLS streams, plus the
 * shared store behind the admin dashboard.
 *
 * Deploy with `wrangler deploy` (see wrangler.toml) or paste this file into
 * the Cloudflare dashboard under Workers → Create → Edit code.
 *
 * Proxy usage:  https://<worker-host>/?url=<absolute-target-url>
 *
 * The worker rewrites relative URLs inside .m3u8 playlists so that segments
 * and sub-playlists are fetched through the proxy too.
 *
 * Shared store:
 *
 *   GET  /api/admin/state   — read the curated dataset (no token needed)
 *   PUT  /api/admin/state   — write the curated dataset (Bearer token needed)
 *
 * The dataset lives in a KV namespace bound as `ADMIN_KV` under the key
 * `admin:state`. Reads are deliberately open: the player fetches them for
 * every visitor, and the data itself is a list of public stream URLs. Writes
 * require the token, because that is what lets the admin publish.
 */

/** The KV key the curated dataset is stored under. */
export const STATE_KEY = "admin:state";

/** The path the shared store is served on. */
export const STATE_PATH = "/api/admin/state";

/**
 * The largest manifest the proxy will buffer.
 *
 * A manifest is read in full so its URLs can be rewritten. Without a cap a
 * hostile or broken upstream can stream gigabytes into the worker's memory.
 * A real HLS manifest is a few kilobytes, so two megabytes is generous.
 */
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;

/**
 * Hostnames that must never be proxied.
 *
 * The worker is an open proxy: anyone can ask it to fetch a URL. Cloudflare's
 * edge blocks the obvious ones today, but the check has to live in the code
 * — the worker is portable, and the explicit blocklist is the defence that
 * travels with it.
 */
const BLOCKED_HOST_SUFFIXES = [".local", ".internal", ".localhost", ".home.arpa"];

/**
 * Hostnames that must never be proxied, whatever the scheme.
 *
 * Loopback reaches the worker's own neighbourhood, and the link-local
 * addresses include the cloud metadata endpoint, which hands out credentials.
 */
const BLOCKED_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::",
  "::1",
  "[::1]",
  "169.254.169.254",
  "metadata.google.internal",
]);

/**
 * Whether a URL may be proxied.
 *
 * Only `http:` and `https:` are allowed, and only to a host that is not
 * private, loopback or link-local.
 *
 * @param {URL} target The parsed target URL.
 * @returns {string} The reason the target is refused, or an empty string
 *   when it is allowed.
 */
function blockedReason(target) {
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    return "Only http and https targets can be proxied.";
  }

  const hostname = target.hostname.toLowerCase().replace(/^\[|\]$/g, "");

  if (BLOCKED_HOSTS.has(hostname)) {
    return "That host cannot be proxied.";
  }

  // The IPv6 loopback and the IPv4 loopback in its expanded form.
  if (hostname === "::1" || hostname === "0:0:0:0:0:0:0:1") {
    return "That host cannot be proxied.";
  }

  // Any address in 127.0.0.0/8.
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) {
    return "That host cannot be proxied.";
  }

  // Any address in 169.254.0.0/16 — the link-local range, which includes
  // the cloud metadata endpoint.
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(hostname)) {
    return "That host cannot be proxied.";
  }

  // The private ranges: 10.0.0.0/8, 172.16.0.0/12 and 192.168.0.0/16.
  // These are the networks of the deployment itself, and an open proxy
  // has no business reaching them.
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) {
    return "That host cannot be proxied.";
  }

  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)) {
    return "That host cannot be proxied.";
  }

  if (/^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(hostname)) {
    return "That host cannot be proxied.";
  }

  for (const suffix of BLOCKED_HOST_SUFFIXES) {
    if (hostname.endsWith(suffix)) {
      return "That host cannot be proxied.";
    }
  }

  return "";
}

/**
 * The cache lifetime for a proxied response.
 *
 * Without these the edge caches nothing and every visitor pays the full
 * origin round trip. The lifetimes follow how fast the thing changes: a
 * live manifest changes every few seconds, a segment never changes, and a
 * growing `.mp4` changes continuously.
 *
 * @param {string} contentType The upstream content type.
 * @param {string} pathname The upstream path.
 * @returns {string} A `Cache-Control` value.
 */
function cacheControlFor(contentType, pathname) {
  const path = pathname.toLowerCase();

  if (contentType.includes("mpegurl")) {
    // A live manifest: short, because it changes.
    return "public, max-age=30";
  }

  if (path.endsWith(".ts") || path.endsWith(".m4s") || path.endsWith(".aac")) {
    // A segment: its name changes when its content does, so it is safe to
    // keep forever.
    return "public, max-age=31536000, immutable";
  }

  if (path.endsWith(".mp4")) {
    // Usually a live file that is still being written.
    return "public, max-age=60";
  }

  return "public, max-age=60";
}


/**
 * The token that authorises writes.
 *
 * It is read from the `ADMIN_TOKEN` environment variable on the worker, so it
 * never appears in the source. Set it with `wrangler secret put ADMIN_TOKEN`,
 * or as a plain variable in wrangler.toml for a local run.
 */
function expectedToken(env) {
  const token = env && env.ADMIN_TOKEN;
  return typeof token === "string" ? token : "";
}

/**
 * CORS headers shared by every response.
 *
 * A `Headers` object rather than a plain one, because the proxy branch calls
 * `.set()` on it to add the upstream content type.
 */
function corsHeaders(extra) {
  const headers = new Headers({
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, PUT, POST, OPTIONS",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Expose-Headers": "Content-Length, Content-Range",
    // A CDN must not serve one origin's CORS headers to another.
    "Vary": "Origin",
  });

  for (const [key, value] of Object.entries(extra || {})) {
    headers.set(key, value);
  }

  return headers;
}

/** Reads the bearer token from the request's Authorization header. */
function bearerToken(request) {
  const header = request.headers.get("Authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : "";
}

/**
 * Serves the shared store.
 *
 * The write path checks the token before it touches KV; the read path does
 * not, because the player needs it without one.
 */
async function handleState(request, url, env) {
  // A write without the right token is refused outright.
  if (request.method === "PUT" || request.method === "POST") {
    const expected = expectedToken(env);
    if (!expected) {
      return new Response("The admin token is not configured on this worker.", {
        status: 503,
        headers: corsHeaders({ "Content-Type": "text/plain" }),
      });
    }

    if (bearerToken(request) !== expected) {
      return new Response("Unauthorized", {
        status: 401,
        headers: corsHeaders({ "Content-Type": "text/plain" }),
      });
    }

    if (!env.ADMIN_KV) {
      return new Response("The admin KV namespace is not bound to this worker.", {
        status: 503,
        headers: corsHeaders({ "Content-Type": "text/plain" }),
      });
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return new Response("The request body is not valid JSON.", {
        status: 400,
        headers: corsHeaders({ "Content-Type": "text/plain" }),
      });
    }

    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return new Response("The dataset must be a JSON object.", {
        status: 400,
        headers: corsHeaders({ "Content-Type": "text/plain" }),
      });
    }

    const payload = {
      state: body,
      updatedAt: Date.now(),
    };

    await env.ADMIN_KV.put(STATE_KEY, JSON.stringify(payload));

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: corsHeaders({ "Content-Type": "application/json", "Cache-Control": "no-store" }),
    });
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", {
      status: 405,
      headers: corsHeaders({ "Content-Type": "text/plain" }),
    });
  }

  if (!env.ADMIN_KV) {
    return new Response("The admin KV namespace is not bound to this worker.", {
      status: 503,
      headers: corsHeaders({ "Content-Type": "text/plain" }),
    });
  }

  const stored = await env.ADMIN_KV.get(STATE_KEY);

  if (!stored) {
    // Nothing published yet — an empty dataset, not an error. The player
    // treats it as "no curated content" rather than as a failure.
    return new Response(
      JSON.stringify({ state: { playlists: [], channels: [], updatedAt: 0 }, updatedAt: 0 }),
      { status: 200, headers: corsHeaders({ "Content-Type": "application/json", "Cache-Control": "no-store" }) },
    );
  }

  return new Response(stored, {
    status: 200,
    headers: corsHeaders({ "Content-Type": "application/json", "Cache-Control": "no-store" }),
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Handle CORS preflight requests
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, HEAD, PUT, POST, OPTIONS",
          "Access-Control-Allow-Headers": "*",
        },
      });
    }

    // The shared store is served before the proxy branch, because the proxy
    // branch rejects any request without a `url` parameter.
    if (url.pathname === STATE_PATH) {
      return handleState(request, url, env);
    }

    const targetUrl = url.searchParams.get("url");
    if (!targetUrl) {
      // The CORS headers matter here: the admin dashboard's health probe
      // asks for exactly this URL to check that the worker is alive, and a
      // response without `Access-Control-Allow-Origin` is blocked by the
      // browser before the dashboard can read the status — so the probe
      // would report the worker as offline when it is running fine.
      return new Response("Missing ?url= parameter", {
        status: 400,
        headers: corsHeaders({ "Content-Type": "text/plain" }),
      });
    }

    let parsedTarget;
    try {
      parsedTarget = new URL(targetUrl);
    } catch {
      return new Response("Invalid target URL", {
        status: 400,
        headers: corsHeaders({ "Content-Type": "text/plain" }),
      });
    }

    // The worker is an open proxy, so the target is checked before it is
    // fetched. A refusal here never touches the upstream.
    const refusal = blockedReason(parsedTarget);
    if (refusal) {
      return new Response(refusal, {
        status: 400,
        headers: corsHeaders({ "Content-Type": "text/plain" }),
      });
    }

    // Forward request with standard media headers
    const proxyHeaders = new Headers();
    proxyHeaders.set(
      "User-Agent",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    );
    if (request.headers.has("Range")) {
      proxyHeaders.set("Range", request.headers.get("Range"));
    }

    try {
      // The upstream fetch goes through `env.fetch` when the binding
      // provides one. In production there is no such binding, so this is
      // the platform's own `fetch`; the seam exists so the verification
      // scripts can point the worker at a local upstream without giving
      // up the loopback refusal that the same scripts check.
      const upstream = (env && env.fetch) || fetch;

      const response = await upstream(parsedTarget.toString(), {
        method: request.method,
        headers: proxyHeaders,
        redirect: "follow",
      });

      const contentType = response.headers.get("content-type") || "";

      // The body is read once. The first chunk is kept so the manifest can
      // be recognised by its content, and the rest of the stream follows it.
      //
      // Cloning the response instead would leave the clone's copy of the
      // body buffering in the background after the first chunk is read —
      // for a large response that means the whole body is held in memory
      // and the upstream connection is never released.
      const reader = response.body?.getReader();
      let prefix = null;

      if (reader) {
        const first = await reader.read();
        if (!first.done && first.value) prefix = first.value;
      }

      // A manifest is identified by its content type, its extension, or — the
      // ground truth — its first bytes. Providers serve HLS manifests from PHP
      // scripts and from extensionless paths far too often for either header
      // to be reliable on its own.
      const sniffed = prefix ? looksLikeManifest(prefix) : false;

      const isM3u8 =
        contentType.includes("mpegurl") ||
        contentType.includes("x-mpegurl") ||
        parsedTarget.pathname.endsWith(".m3u8") ||
        sniffed;

      const cors = corsHeaders();

      // Relative URLs resolve against the *final* URL, not the requested one:
      // the manifest may have been reached through a redirect, and its
      // relative segments are relative to where it actually lives.
      const base = response.url || parsedTarget.toString();

      // Rewrite relative URLs inside .m3u8 playlists so chunks also use the proxy
      if (isM3u8) {
        const text = await readBounded(prefix, reader);
        if (text === null) {
          return new Response("The manifest is too large to proxy.", {
            status: 502,
            headers: corsHeaders({ "Content-Type": "text/plain" }),
          });
        }

        const proxyOrigin = `${url.origin}${url.pathname}`;

        const rewritten = text
          .split("\n")
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) return line;

            // Rewrite URI="..." attributes inside tags like #EXT-X-KEY or #EXT-X-MEDIA
            if (trimmed.startsWith("#")) {
              return line.replace(/URI="([^"]+)"/g, (_, uri) => {
                const resolved = new URL(uri, base).toString();
                return `URI="${proxyOrigin}?url=${encodeURIComponent(resolved)}"`;
              });
            }

            // Rewrite media segment or sub-playlist lines
            const resolved = new URL(trimmed, base).toString();
            return `${proxyOrigin}?url=${encodeURIComponent(resolved)}`;
          })
          .join("\n");

        cors.set("Content-Type", "application/vnd.apple.mpegurl");
        cors.set("Cache-Control", cacheControlFor(contentType, parsedTarget.pathname));
        return new Response(rewritten, {
          status: response.status,
          headers: cors,
        });
      }

      // Stream binary video chunks (.ts, .m4s, .mp4) directly without buffering
      if (contentType) cors.set("Content-Type", contentType);
      cors.set("Cache-Control", cacheControlFor(contentType, parsedTarget.pathname));
      if (response.headers.has("Content-Length")) {
        cors.set("Content-Length", response.headers.get("Content-Length"));
      }
      if (response.headers.has("Content-Range")) {
        cors.set("Content-Range", response.headers.get("Content-Range"));
      }

      // The first chunk was already read to recognise the manifest, so it
      // is put back in front of the rest of the stream.
      const body = reader
        ? new ReadableStream({
            start(controller) {
              if (prefix) controller.enqueue(prefix);
              pump(controller, reader);
            },
          })
        : response.body;

      return new Response(body, {
        status: response.status,
        headers: cors,
      });
    } catch (err) {
      return new Response(`Proxy fetch failed: ${err.message}`, {
        status: 502,
        headers: corsHeaders(),
      });
    }
  },
};

/**
 * Reads a response body as text, refusing to buffer past a limit.
 *
 * `response.text()` is unbounded: a hostile or broken upstream can stream
 * gigabytes into the worker's memory, and a manifest has to be read in full
 * so its URLs can be rewritten. The read stops as soon as the limit is
 * passed, and the upstream stream is cancelled rather than left to run.
 *
 * @param {Uint8Array|null} prefix The first chunk, already read.
 * @param {ReadableStreamDefaultReader|null} reader The rest of the body.
 * @returns {Promise<string|null>} The body as text, or null when it is
 *   larger than {@link MAX_MANIFEST_BYTES}.
 */
async function readBounded(prefix, reader) {
  if (!reader) return prefix ? new TextDecoder().decode(prefix) : "";

  const decoder = new TextDecoder();
  const chunks = [];
  let total = prefix ? prefix.byteLength : 0;

  try {
    if (prefix) chunks.push(decoder.decode(prefix, { stream: true }));

    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;

      total += value.byteLength;
      if (total > MAX_MANIFEST_BYTES) {
        // The upstream is not allowed to keep streaming into a body that
        // will never be used.
        await reader.cancel().catch(() => {});
        return null;
      }

      chunks.push(decoder.decode(value, { stream: true }));
    }

    chunks.push(decoder.decode());
    return chunks.join("");
  } catch {
    return null;
  }
}

/**
 * Whether a chunk of bytes starts with the HLS manifest header.
 *
 * The content type and the URL extension both lie often enough — a PHP
 * script returning a manifest as `text/html`, a manifest served from
 * `/live/2/` — that the body itself is the only reliable signal.
 *
 * @param {Uint8Array} bytes The first bytes of the body.
 * @returns True when the bytes start with the `#EXTM3U` header.
 */
function looksLikeManifest(bytes) {
  try {
    // The header may be preceded by a byte-order mark or whitespace.
    const head = new TextDecoder()
      .decode(bytes.subarray(0, 64))
      .replace(/^\uFEFF/, "")
      .trimStart();

    return head.startsWith("#EXTM3U");
  } catch {
    return false;
  }
}

/**
 * Copies the rest of a stream into another one.
 *
 * @param {ReadableStreamDefaultController} controller The target.
 * @param {ReadableStreamDefaultReader} reader The source.
 */
function pump(controller, reader) {
  const send = async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) {
          controller.close();
          return;
        }
        if (value) controller.enqueue(value);
      }
    } catch {
      controller.error();
    }
  };

  void send();
}
