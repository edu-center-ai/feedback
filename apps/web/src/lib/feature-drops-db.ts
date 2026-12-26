// Reads and checks for in-app announcements. Server only.
import { attachment, changelogEntry } from "@openheard/db";
import type { Db } from "@openheard/db";
import { and, desc, eq, gt, isNotNull, isNull, or } from "drizzle-orm";

import { type Drop, UPLOAD, dropSchema } from "./feature-drops";

const MAX_DROPS = 20;

export class DropError extends Error {
  status = 422;
}

// The columns to save. An uploaded image must be this workspace's own.
export async function checkDrop(db: Db, workspaceId: string, input: Drop) {
  const parsed = dropSchema.safeParse(input);
  if (!parsed.success) throw new DropError(parsed.error.issues[0]!.message);
  const upload = parsed.data.imageUrl && UPLOAD.exec(parsed.data.imageUrl);
  if (upload) {
    const [row] = await db.select({ id: attachment.id }).from(attachment).where(and(eq(attachment.id, upload[1]!), eq(attachment.workspaceId, workspaceId))).limit(1);
    if (!row) throw new DropError("That image is no longer available. Upload it again.");
  }
  return { ...parsed.data, audiences: parsed.data.audiences.length ? parsed.data.audiences : null };
}

// What the app shows now: published, addressed to someone, not expired.
export async function listFeatureDrops(db: Db, workspaceId: string, origin: string, now = new Date()) {
  const rows = await db
    .select()
    .from(changelogEntry)
    .where(and(eq(changelogEntry.workspaceId, workspaceId), isNotNull(changelogEntry.publishedAt), isNotNull(changelogEntry.audiences), or(isNull(changelogEntry.expiresAt), gt(changelogEntry.expiresAt, now))))
    .orderBy(desc(changelogEntry.publishedAt), desc(changelogEntry.id))
    .limit(MAX_DROPS);
  return rows.map((e) => ({
    id: e.id,
    title: e.title,
    body: e.body,
    version: e.version,
    audiences: e.audiences!,
    imageUrl: e.imageUrl?.startsWith("/") ? origin + e.imageUrl : e.imageUrl,
    actionLabel: e.actionLabel,
    actionUrl: e.actionUrl,
    publishedAt: e.publishedAt,
    expiresAt: e.expiresAt,
  }));
}
