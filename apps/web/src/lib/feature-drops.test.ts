// In-app announcements against the real migrations: who gets what, and what
// an edit through any of the three doors keeps.
import { createClient } from "@libsql/client";
import type { Db } from "@openheard/db";
import * as schema from "@openheard/db/schema/index";
import { drizzle } from "drizzle-orm/libsql";
import { eq } from "drizzle-orm";
import { readFileSync, readdirSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ BETTER_AUTH_SECRET: "test-secret-not-a-real-one-32chars" }) as Record<string, unknown>);
vi.mock("@openheard/env/server", () => ({ env }));
vi.mock("@openheard/db", async () => ({ ...(await import("@openheard/db/schema/index")) }));

import { sweepUnclaimed } from "./attachment-db";
import { dropFromInput, dropSchema } from "./feature-drops";
import { listFeatureDrops } from "./feature-drops-db";
import { mutateDraftChangelog, mutatePublishChangelog } from "./api-actions";
import { changelogById, saveChangelog } from "./ops/content";
import type { OpCtx } from "./ops/context";

const MIGRATIONS = new URL("../../../../packages/db/migrations/", import.meta.url).pathname;
const HUB = "https://hub.example";
let db: Db;
let ctx: OpCtx;

beforeEach(async () => {
  const client = createClient({ url: ":memory:" });
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    await client.executeMultiple(readFileSync(MIGRATIONS + file, "utf8").replaceAll("--> statement-breakpoint", ""));
  }
  db = drizzle(client, { schema }) as unknown as Db;
  await db.insert(schema.user).values({ id: "ann", name: "Ann", email: "ann@example.com" });
  const [workspace] = await db.insert(schema.workspace).values([{ id: "acme" }, { id: "other" }]).returning();
  ctx = { db, workspace: workspace!, actor: null, origin: "" };
});

const titles = async (now?: Date) => (await listFeatureDrops(db, "acme", HUB, now)).map((d) => d.title);
const image = (id: string, workspaceId = "acme") => db.insert(schema.attachment).values({ id, workspaceId, uploaderId: "ann", key: `${workspaceId}/${id}`, contentType: "image/png", size: 1, createdAt: new Date(0) });

describe("listFeatureDrops", () => {
  it("returns only published, addressed, unexpired entries of the workspace", async () => {
    await saveChangelog(ctx, { title: "Hub only", publish: true });
    await saveChangelog(ctx, { title: "Draft drop", publish: false, drop: { audiences: ["teacher"] } });
    await saveChangelog({ ...ctx, workspace: { ...ctx.workspace, id: "other" } }, { title: "Elsewhere", publish: true, drop: { audiences: ["teacher"] } });
    await saveChangelog(ctx, { title: "Until March", publish: true, drop: { audiences: ["student"], expiresAt: new Date("2030-03-01T00:00:00Z") } });
    expect(await titles(new Date("2030-02-28T23:59:59Z"))).toEqual(["Until March"]);
    expect(await titles(new Date("2030-03-01T00:00:00Z"))).toEqual([]);
  });

  it("gives uploaded images the hub's address", async () => {
    await image("aaaaaaaaaaaaaaaaaaaa");
    await saveChangelog(ctx, { title: "With image", publish: true, drop: { audiences: ["center_admin"], imageUrl: "/uploads/aaaaaaaaaaaaaaaaaaaa", actionLabel: "Mở", actionUrl: "/classes" } });
    expect(await listFeatureDrops(db, "acme", HUB)).toMatchObject([{ audiences: ["center_admin"], imageUrl: `${HUB}/uploads/aaaaaaaaaaaaaaaaaaaa`, actionUrl: "/classes" }]);
  });
});

describe("saving an announcement", () => {
  it("keeps the fields and the publish date when an edit does not mention them", async () => {
    const { id } = await mutateDraftChangelog(ctx, { title: "Điểm danh nhanh", drop: { audiences: ["teacher"] } });
    await mutatePublishChangelog(ctx, id);
    const old = new Date("2026-01-01T00:00:00Z");
    await db.update(schema.changelogEntry).set({ publishedAt: old }).where(eq(schema.changelogEntry.id, id));
    await saveChangelog(ctx, { id, title: "Điểm danh nhanh hơn", publish: true });
    expect(await listFeatureDrops(db, "acme", HUB)).toMatchObject([{ title: "Điểm danh nhanh hơn", audiences: ["teacher"], publishedAt: old }]);
  });

  it("changes only the fields an agent names", async () => {
    const { id } = await saveChangelog(ctx, { title: "Entry", publish: true, drop: { audiences: ["teacher"], actionLabel: "Mở", actionUrl: "/a" } });
    const cur = await changelogById(ctx, id);
    expect(dropFromInput({ title: "x" }, cur)).toBeUndefined();
    await saveChangelog(ctx, { id, title: "Entry", publish: true, drop: dropFromInput({ audiences: ["student"] }, cur) });
    expect(await listFeatureDrops(db, "acme", HUB)).toMatchObject([{ audiences: ["student"], actionLabel: "Mở", actionUrl: "/a" }]);
  });

  it("refuses unsafe links, half a button and another workspace's image", async () => {
    for (const actionUrl of ["javascript:alert(1)", "//evil.example", "/\\evil.example", "http://plain.example"]) {
      expect(dropSchema.safeParse({ actionLabel: "Go", actionUrl }).success, actionUrl).toBe(false);
    }
    expect(dropSchema.safeParse({ actionLabel: "Go" }).success).toBe(false);
    await image("bbbbbbbbbbbbbbbbbbbb", "other");
    await expect(saveChangelog(ctx, { title: "Entry", publish: true, drop: { audiences: ["teacher"], imageUrl: "/uploads/bbbbbbbbbbbbbbbbbbbb" } })).rejects.toThrow("no longer available");
  });

  it("keeps its image through the nightly sweep of unused uploads", async () => {
    await image("aaaaaaaaaaaaaaaaaaaa");
    await image("cccccccccccccccccccc");
    await saveChangelog(ctx, { title: "Entry", publish: false, drop: { audiences: ["teacher"], imageUrl: "/uploads/aaaaaaaaaaaaaaaaaaaa" } });
    expect(await sweepUnclaimed(db)).toBe(1);
    expect((await db.select({ id: schema.attachment.id }).from(schema.attachment)).map((r) => r.id)).toEqual(["aaaaaaaaaaaaaaaaaaaa"]);
  });
});
