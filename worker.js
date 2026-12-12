/**
 * Cloudflare Worker — CORS proxy for IPTV playlists and HLS streams.
 *
 * Deploy with `wrangler deploy` (see wrangler.toml) or paste this file into
 * the Cloudflare dashboard under Workers → Create → Edit code.
 *
 * Usage:  https://<worker-host>/?url=<absolute-target-url>
 *
 * The worker rewrites relative URLs inside .m3u8 playlists so that segments
 * and sub-playlists are fetched through the proxy too.
 */

export default {
  async fetch(request) {
    const url = new URL(request.url);

    // Handle CORS preflight requests
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
          "Access-Control-Allow-Headers": "*",
        },
      });
    }

    const targetUrl = url.searchParams.get("url");
    if (!targetUrl) {
      return new Response("Missing ?url= parameter", { status: 400 });
    }

    let parsedTarget;
    try {
      parsedTarget = new URL(targetUrl);
    } catch {
      return new Response("Invalid target URL", { status: 400 });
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
      const isM3u8 =
        contentType.includes("mpegurl") ||
        contentType.includes("x-mpegurl") ||
        parsedTarget.pathname.endsWith(".m3u8");

      const corsHeaders = new Headers({
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        "Access-Control-Allow-Headers": "*",
        "Access-Control-Expose-Headers": "Content-Length, Content-Range",
      });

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
                const resolved = new URL(uri, parsedTarget).toString();
                return `URI="${proxyOrigin}?url=${encodeURIComponent(resolved)}"`;
              });
            }

            // Rewrite media segment or sub-playlist lines
            const resolved = new URL(trimmed, parsedTarget).toString();
            return `${proxyOrigin}?url=${encodeURIComponent(resolved)}`;
          })
          .join("\n");

        corsHeaders.set("Content-Type", "application/vnd.apple.mpegurl");
        return new Response(rewritten, {
          status: response.status,
          headers: corsHeaders,
        });
      }

      // Stream binary video chunks (.ts, .m4s, .mp4) directly without buffering
      if (contentType) corsHeaders.set("Content-Type", contentType);
      if (response.headers.has("Content-Length")) {
        corsHeaders.set("Content-Length", response.headers.get("Content-Length"));
      }
      if (response.headers.has("Content-Range")) {
        corsHeaders.set("Content-Range", response.headers.get("Content-Range"));
      }

      return new Response(response.body, {
        status: response.status,
        headers: corsHeaders,
      });
    } catch (err) {
      return new Response(`Proxy fetch failed: ${err.message}`, {
        status: 502,
        headers: { "Access-Control-Allow-Origin": "*" },
      });
    }
  },
};
