import { createFileRoute } from "@tanstack/react-router";

// The announcements the FlowCenter app shows. No key: every entry here is
// already public on the changelog, so the app holds no credential for the hub.
export const Route = createFileRoute("/feature-drops.json")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const [{ createDb }, { workspaceFromRequest }, { rateLimit, rateLimitResponse }, { listFeatureDrops }] = await Promise.all([
          import("@openheard/db"),
          import("@/lib/session"),
          import("@/lib/rate-limit"),
          import("@/lib/feature-drops-db"),
        ]);
        const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
        const limited = await rateLimit(`feature-drops:${ip}`, { window: 60, max: 120 });
        if (!limited.allowed) return rateLimitResponse(limited.retryAfter ?? 60);
        const ws = await workspaceFromRequest(request);
        if (!ws) return Response.json({ error: "Not found" }, { status: 404 });
        const drops = await listFeatureDrops(createDb(), ws.id, new URL(request.url).origin);
        return Response.json({ drops }, { headers: { "cache-control": "public, max-age=60" } });
      },
    },
  },
});
