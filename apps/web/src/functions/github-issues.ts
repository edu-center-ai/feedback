import { createDb, githubIssue, post } from "@openheard/db";
import { createServerFn } from "@tanstack/react-start";
import { and, eq, isNull, lt } from "drizzle-orm";
import { z } from "zod";

import { feedbackBacklink, githubInstallation } from "@/lib/github-app.server";
import { githubIssueCopy, githubRepository } from "@/lib/github-issues";
import { requireAdmin, sessionMiddleware, type Workspace } from "@/lib/session";
import { listStatuses } from "@/lib/status-db";

const id = z.number().int().positive();
const reconciliationDelay = 120_000;

async function publicPost(postId: number, workspace: Workspace) {
  if (workspace.id !== "default") throw new Error("Tích hợp chỉ dành cho bảng FlowCenter.");
  const db = createDb();
  const [row] = await db.select({ status: post.status }).from(post)
    .where(and(eq(post.id, postId), eq(post.workspaceId, workspace.id), isNull(post.mergedIntoId))).limit(1);
  if (!row || (workspace.requireApproval && (await listStatuses(db, workspace.id)).some(s => s.key === row.status && s.kind === "review"))) {
    throw new Error("Chỉ có thể liên kết góp ý đã công khai và chưa được gộp.");
  }
  return db;
}

export const createGitHubIssue = createServerFn({ method: "POST" })
  .middleware([sessionMiddleware])
  .validator((input: unknown) => z.object({ postId: id, repository: githubRepository, copy: githubIssueCopy }).parse(input))
  .handler(async ({ context, data }) => {
    requireAdmin(context.user);
    const db = await publicPost(data.postId, context.workspace);
    const where = eq(githubIssue.postId, data.postId);
    const [existing] = await db.select().from(githubIssue).where(where).limit(1);
    if (existing) return existing;

    const backlink = feedbackBacklink(data.postId);
    const api = await githubInstallation(data.repository, "write");
    const [claim] = await db.insert(githubIssue).values({ postId: data.postId, repository: data.repository }).onConflictDoNothing().returning();
    if (!claim) {
      const [winner] = await db.select().from(githubIssue).where(where).limit(1);
      return winner;
    }

    // GitHub has no idempotency key for issue creation. If the response or
    // local write is lost, keep the claim and reconcile with Link existing.
    const number = await api.create(data.copy.title, `${data.copy.description}\n\n[Góp ý trên FlowCenter](${backlink})`);
    const [linked] = await db.update(githubIssue).set({ number }).where(and(where, isNull(githubIssue.number))).returning();
    return linked;
  });

export const linkGitHubIssue = createServerFn({ method: "POST" })
  .middleware([sessionMiddleware])
  .validator((input: unknown) => z.object({ postId: id, repository: githubRepository, number: id }).parse(input))
  .handler(async ({ context, data }) => {
    requireAdmin(context.user);
    const db = await publicPost(data.postId, context.workspace);
    const where = eq(githubIssue.postId, data.postId);
    const cutoff = new Date(Date.now() - reconciliationDelay);
    const [existing] = await db.select().from(githubIssue).where(where).limit(1);
    if (existing?.number) return existing;
    if (existing && (existing.repository !== data.repository || existing.startedAt >= cutoff)) {
      throw new Error("Hãy đợi hai phút và kiểm tra kho đã chọn trước khi khôi phục liên kết.");
    }
    await (await githubInstallation(data.repository, "read")).check(data.number);
    const [linked] = await db.insert(githubIssue).values(data).onConflictDoUpdate({
      target: githubIssue.postId,
      set: { number: data.number },
      setWhere: and(isNull(githubIssue.number), eq(githubIssue.repository, data.repository), lt(githubIssue.startedAt, cutoff)),
    }).returning();
    if (!linked) throw new Error("Trạng thái liên kết đã thay đổi. Hãy tải lại góp ý.");
    return linked;
  });
