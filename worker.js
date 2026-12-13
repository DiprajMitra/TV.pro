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
const STATE_KEY = "admin:state";

/** The path the shared store is served on. */
const STATE_PATH = "/api/admin/state";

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
      headers: corsHeaders({ "Content-Type": "application/json" }),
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
      { status: 200, headers: corsHeaders({ "Content-Type": "application/json" }) },
    );
  }

  return new Response(stored, {
    status: 200,
    headers: corsHeaders({ "Content-Type": "application/json" }),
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
      const response = await fetch(parsedTarget.toString(), {
        method: request.method,
        headers: proxyHeaders,
        redirect: "follow",
      });

      const contentType = response.headers.get("content-type") || "";

      // A manifest is identified by its content type, its extension, or — the
      // ground truth — its first bytes. Providers serve HLS manifests from PHP
      // scripts and from extensionless paths far too often for either header
      // to be reliable on its own.
      const sniffed = await sniffManifest(response.clone());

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
        const text = await response.text();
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
        return new Response(rewritten, {
          status: response.status,
          headers: cors,
        });
      }

      // Stream binary video chunks (.ts, .m4s, .mp4) directly without buffering
      if (contentType) cors.set("Content-Type", contentType);
      if (response.headers.has("Content-Length")) {
        cors.set("Content-Length", response.headers.get("Content-Length"));
      }
      if (response.headers.has("Content-Range")) {
        cors.set("Content-Range", response.headers.get("Content-Range"));
      }

      return new Response(response.body, {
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
 * Reads the first bytes of a response and reports whether it is an HLS
 * manifest.
 *
 * The content type and the URL extension both lie often enough — a PHP
 * script returning a manifest as `text/html`, a manifest served from
 * `/live/2/` — that the body itself is the only reliable signal.
 *
 * Only the first bytes are read, and the response is read from a clone, so
 * the original body still streams through untouched. Buffering the whole
 * response for every proxied segment would be wasteful.
 *
 * @param response The response to sniff. Its body is consumed.
 * @returns True when the body starts with the `#EXTM3U` header.
 */
async function sniffManifest(response) {
  try {
    const reader = response.body?.getReader();
    if (!reader) return false;

    const { value, done } = await reader.read();
    if (done || !value) return false;

    // The header may be preceded by a byte-order mark or whitespace.
    const head = new TextDecoder()
      .decode(value.subarray(0, 64))
      .replace(/^﻿/, "")
      .trimStart();

    return head.startsWith("#EXTM3U");
  } catch {
    // A body that cannot be read is not a manifest we can rewrite.
    return false;
  }
}
