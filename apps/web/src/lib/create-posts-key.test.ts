// A key that may only create posts, sent through the real API and MCP routes.
import { createClient } from "@libsql/client";
import type { Db } from "@openheard/db";
import * as schema from "@openheard/db/schema/index";
import { drizzle } from "drizzle-orm/libsql";
import { readFileSync, readdirSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@openheard/env/server", () => ({ env: { BETTER_AUTH_SECRET: "test-secret-not-a-real-one-32chars" } }));
vi.mock("@openheard/db", async () => ({ ...(await import("@openheard/db/schema/index")), createDb: () => state.db }));
vi.mock("@/lib/email", () => ({ sendInviteEmail: vi.fn(), sendEmail: vi.fn(async () => ({ ok: true })) }));

import { Route as Api } from "@/routes/api/v1/$";
import { Route as Mcp } from "@/routes/api/mcp";

type Handler = (ctx: { request: Request; params: { _splat: string } }) => Promise<Response>;
const handlers = (route: unknown) => (route as { options: { server: { handlers: Record<string, Handler> } } }).options.server.handlers;

const MIGRATIONS = new URL("../../../../packages/db/migrations/", import.meta.url).pathname;
const TOKENS = { posts: `oh_posts_${"x".repeat(20)}`, workspace: `oh_space_${"x".repeat(20)}` };
let db: Db;

function call(token: string, method: "GET" | "POST", path: string, body?: unknown) {
  const url = new URL(`http://localhost/api/v1/${path}`);
  const request = new Request(url, { method, headers: { authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return handlers(Api)[method]!({ request, params: { _splat: url.pathname.slice("/api/v1/".length) } });
}

beforeEach(async () => {
  const client = createClient({ url: ":memory:" });
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    await client.executeMultiple(readFileSync(MIGRATIONS + file, "utf8").replaceAll("--> statement-breakpoint", ""));
  }
  db = drizzle(client, { schema }) as unknown as Db;
  state.db = db;
  await db.insert(schema.user).values({ id: "ann", name: "Ann", email: "ann@example.com", emailVerified: true });
  for (const id of ["acme", "beta"]) {
    await db.insert(schema.workspace).values({ id, name: id });
    await db.insert(schema.membership).values({ workspaceId: id, userId: "ann", role: "admin" });
    await db.insert(schema.status).values(schema.DEFAULT_STATUSES.map((s, i) => ({ workspaceId: id, ...s, position: i })));
    await db.insert(schema.board).values({ id: `${id}-ideas`, workspaceId: id, name: "Ideas" });
  }
  await db.insert(schema.post).values({ id: 1, workspaceId: "acme", boardId: "acme-ideas", title: "Dark mode", body: "" });
  for (const [name, token] of Object.entries(TOKENS)) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    await db.insert(schema.apiKey).values({
      id: name,
      workspaceId: "acme",
      name,
      prefix: token.slice(0, 11),
      hash: Buffer.from(digest).toString("hex"),
      scope: name === "posts" ? "create_posts" : "workspace",
      createdBy: "ann",
    });
  }
});

it("creates a post with no author, even though a person made the key", async () => {
  const res = await call(TOKENS.posts, "POST", "posts", { title: "Print payslips", body: "For everyone", board: "acme-ideas" });
  expect(res.status).toBe(201);
  const { id } = (await res.json()) as { id: number };
  const rows = await db.select().from(schema.post);
  expect(rows.find((p) => p.id === id)).toMatchObject({ workspaceId: "acme", title: "Print payslips", authorId: null });
});

it("refuses every other call, another workspace and naming an author", async () => {
  const post = { title: "Print payslips", board: "acme-ideas" };
  const refused = [
    ["GET", "posts"],
    ["GET", "posts/1"],
    ["GET", "boards"],
    ["GET", "changelog"],
    ["POST", "posts/1/status", { status: "planned" }],
    ["POST", "posts/1/comments", { body: "hi" }],
    ["POST", "changelog", { title: "Release" }],
    ["POST", "changelog/1/publish", {}],
    ["POST", "posts?workspace=beta", { ...post, board: "beta-ideas" }],
    ["POST", "posts", { ...post, author_email: "ann@example.com" }],
  ] as const;
  for (const [method, path, body] of refused) expect((await call(TOKENS.posts, method, path, body)).status, `${method} ${path}`).toBe(403);

  const mcp = new Request("http://localhost/api/mcp", { method: "POST", headers: { authorization: `Bearer ${TOKENS.posts}` }, body: "{}" });
  expect((await handlers(Mcp).POST!({ request: mcp, params: { _splat: "" } })).status).toBe(403);

  expect(await db.select().from(schema.post)).toHaveLength(1);
  expect(await db.select().from(schema.comment)).toHaveLength(0);
});

it("leaves workspace keys as they were", async () => {
  expect((await call(TOKENS.workspace, "GET", "posts/1")).status).toBe(200);
  expect((await call(TOKENS.workspace, "POST", "posts/1/status", { status: "planned" })).status).toBe(200);
  const res = await call(TOKENS.workspace, "POST", "posts", { title: "Named post", board: "acme-ideas", author_email: "ann@example.com" });
  expect(res.status).toBe(201);
});
