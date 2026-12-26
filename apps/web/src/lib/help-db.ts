// Help center reads, shared by the server functions, the HTTP API, MCP and
// (later) the widget. Server only: import from functions and API routes, never
// from a route component.
import type { Db } from "@openheard/db";
import { user } from "@openheard/db/schema/auth";
import { helpArticle, helpArticleFeedback, helpCollection } from "@openheard/db/schema/help";
import { and, asc, desc, eq, notInArray, sql } from "drizzle-orm";

import { matcher, searchTerms } from "./fold";
import { summary } from "./help";

export type HelpSearchHit = { id: number; slug: string; title: string; excerpt: string; collection: { slug: string; title: string } | null };

const published = (workspaceId: string) => and(eq(helpArticle.workspaceId, workspaceId), eq(helpArticle.status, "published"));

// Lists only need enough of the body to fill in a missing excerpt. Reading the
// head of each body keeps a page listing many long articles cheap.
const bodyHead = sql<string>`substr(${helpArticle.body}, 1, 600)`;

// Published articles only. A title hit is worth three body hits, an excerpt
// hit two, each query word scored on its own. `minScore` lets the new-post
// suggestions ask for a stronger match than the search box does: one title
// word or two body words, and two of the words when there are that many.
export async function searchHelpArticles(db: Db, workspaceId: string, q: string, opts: { limit?: number; minScore?: number } = {}): Promise<HelpSearchHit[]> {
  const terms = searchTerms(q);
  if (!terms.length) return [];
  const rows = await db
    .select({
      id: helpArticle.id,
      slug: helpArticle.slug,
      title: helpArticle.title,
      excerpt: helpArticle.excerpt,
      body: sql<string>`substr(${helpArticle.body}, 1, 20000)`,
      collectionSlug: helpCollection.slug,
      collectionTitle: helpCollection.title,
    })
    .from(helpArticle)
    .leftJoin(helpCollection, eq(helpCollection.id, helpArticle.collectionId))
    .where(published(workspaceId))
    .orderBy(asc(helpArticle.position), asc(helpArticle.title))
    .limit(500);
  const limit = Math.min(Math.max(Math.trunc(Number.isFinite(opts.limit) ? opts.limit! : 8), 1), 25);
  const minScore = Math.max(1, opts.minScore ?? 1);
  const minWords = minScore > 1 ? Math.min(2, terms.length) : 1;
  const match = matcher(terms);
  return rows
    .map((r) => {
      const [title, excerpt, body] = [match(r.title), match(r.excerpt ?? ""), match(r.body)];
      return { r, score: sum(title) * 3 + sum(excerpt) * 2 + sum(body), hits: terms.filter((_, i) => title[i] || excerpt[i] || body[i]).length };
    })
    .filter((x) => x.score >= minScore && x.hits >= minWords)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ r }) => ({
      id: r.id,
      slug: r.slug,
      title: r.title,
      excerpt: r.excerpt || summary(r.body.slice(0, 600), 140),
      collection: r.collectionSlug ? { slug: r.collectionSlug, title: r.collectionTitle! } : null,
    }));
}

const sum = (hits: boolean[]) => hits.filter(Boolean).length;

// Collections in order, each with its published articles. Collections with
// nothing published are left out; so are uncategorised articles' empty group.
export async function helpCenterIndex(db: Db, workspaceId: string) {
  const [collections, articles] = await Promise.all([
    db.select({ id: helpCollection.id, slug: helpCollection.slug, title: helpCollection.title, description: helpCollection.description, icon: helpCollection.icon }).from(helpCollection).where(eq(helpCollection.workspaceId, workspaceId)).orderBy(asc(helpCollection.position), asc(helpCollection.id)),
    db
      .select({ id: helpArticle.id, slug: helpArticle.slug, title: helpArticle.title, excerpt: helpArticle.excerpt, body: bodyHead, collectionId: helpArticle.collectionId, helpfulCount: helpArticle.helpfulCount, updatedAt: helpArticle.updatedAt })
      .from(helpArticle)
      .where(published(workspaceId))
      .orderBy(asc(helpArticle.position), asc(helpArticle.id)),
  ]);
  const slim = articles.map(({ body, helpfulCount, ...a }) => ({ ...a, excerpt: a.excerpt || summary(body, 140) }));
  const grouped = collections.map((c) => ({ ...c, articles: slim.filter((a) => a.collectionId === c.id) })).filter((c) => c.articles.length);
  const loose = slim.filter((a) => a.collectionId === null || !collections.some((c) => c.id === a.collectionId));
  // "Popular" is whatever readers found most helpful. Ties keep the team's order.
  const popular = [...articles]
    .sort((a, b) => b.helpfulCount - a.helpfulCount)
    .slice(0, 3)
    .map((a) => ({ slug: a.slug, title: a.title, collection: collections.find((c) => c.id === a.collectionId)?.title ?? null }));
  return { collections: grouped, uncategorised: loose, popular, total: slim.length };
}

// The side nav on article and collection pages: titles only, in the same
// order and with the same empty collections left out as the index.
export async function helpNav(db: Db, workspaceId: string) {
  const [collections, articles] = await Promise.all([
    db.select({ id: helpCollection.id, slug: helpCollection.slug, title: helpCollection.title, icon: helpCollection.icon }).from(helpCollection).where(eq(helpCollection.workspaceId, workspaceId)).orderBy(asc(helpCollection.position), asc(helpCollection.id)),
    db.select({ slug: helpArticle.slug, title: helpArticle.title, collectionId: helpArticle.collectionId }).from(helpArticle).where(published(workspaceId)).orderBy(asc(helpArticle.position), asc(helpArticle.id)),
  ]);
  return collections
    .map((c) => ({ slug: c.slug, title: c.title, icon: c.icon, articles: articles.filter((a) => a.collectionId === c.id).map(({ slug, title }) => ({ slug, title })) }))
    .filter((c) => c.articles.length);
}

// Records one reader's answer and recounts the article's totals from the
// answers table in the same transaction. Counting rather than adding means
// two requests changing the same answer at once cannot move a total twice.
export async function recordHelpVote(db: Db, articleId: number, voter: string, helpful: boolean) {
  const answered = (yes: boolean) =>
    sql<number>`(select count(*) from ${helpArticleFeedback} where ${helpArticleFeedback.articleId} = ${articleId} and ${helpArticleFeedback.helpful} = ${yes ? 1 : 0})`;
  await db.batch([
    db.insert(helpArticleFeedback).values({ articleId, voter, helpful }).onConflictDoUpdate({ target: [helpArticleFeedback.articleId, helpArticleFeedback.voter], set: { helpful } }),
    db.update(helpArticle).set({ helpfulCount: answered(true), unhelpfulCount: answered(false) }).where(eq(helpArticle.id, articleId)),
  ]);
}

// Deletes one article and its answers. Foreign keys are not enforced on every
// SQLite connection, so the answers go explicitly rather than by cascade.
export async function removeHelpArticle(db: Db, workspaceId: string, articleId: number) {
  const owned = and(eq(helpArticle.id, articleId), eq(helpArticle.workspaceId, workspaceId));
  await db.batch([
    db.delete(helpArticleFeedback).where(sql`${helpArticleFeedback.articleId} in (select ${helpArticle.id} from ${helpArticle} where ${owned})`),
    db.delete(helpArticle).where(owned),
  ]);
}

// One article by slug. Drafts only when the caller is on the team.
export async function helpArticleBySlug(db: Db, workspaceId: string, slug: string, opts: { drafts?: boolean } = {}) {
  const [row] = await db
    .select({
      id: helpArticle.id,
      slug: helpArticle.slug,
      title: helpArticle.title,
      excerpt: helpArticle.excerpt,
      body: helpArticle.body,
      status: helpArticle.status,
      collectionId: helpArticle.collectionId,
      helpfulCount: helpArticle.helpfulCount,
      unhelpfulCount: helpArticle.unhelpfulCount,
      publishedAt: helpArticle.publishedAt,
      updatedAt: helpArticle.updatedAt,
      authorName: user.name,
      authorImage: user.image,
    })
    .from(helpArticle)
    .leftJoin(user, eq(user.id, helpArticle.authorId))
    .where(and(eq(helpArticle.workspaceId, workspaceId), eq(helpArticle.slug, slug), opts.drafts ? undefined : eq(helpArticle.status, "published")))
    .limit(1);
  if (!row) return null;
  const collection = row.collectionId
    ? ((await db.select({ id: helpCollection.id, slug: helpCollection.slug, title: helpCollection.title, icon: helpCollection.icon }).from(helpCollection).where(and(eq(helpCollection.id, row.collectionId), eq(helpCollection.workspaceId, workspaceId))).limit(1))[0] ?? null)
    : null;
  // Related: the rest of this collection first, topped up with the most
  // helpful articles elsewhere.
  const relatedCols = { slug: helpArticle.slug, title: helpArticle.title, collection: helpCollection.title };
  const sameCollection = collection
    ? await db
        .select(relatedCols)
        .from(helpArticle)
        .leftJoin(helpCollection, eq(helpCollection.id, helpArticle.collectionId))
        .where(and(published(workspaceId), eq(helpArticle.collectionId, collection.id), sql`${helpArticle.id} != ${row.id}`))
        .orderBy(asc(helpArticle.position), asc(helpArticle.id))
        .limit(3)
    : [];
  const elsewhere =
    sameCollection.length < 3
      ? await db
          .select(relatedCols)
          .from(helpArticle)
          .leftJoin(helpCollection, eq(helpCollection.id, helpArticle.collectionId))
          .where(and(published(workspaceId), sql`${helpArticle.id} != ${row.id}`, sameCollection.length ? notInArray(helpArticle.slug, sameCollection.map((r) => r.slug)) : undefined))
          .orderBy(desc(helpArticle.helpfulCount), asc(helpArticle.position))
          .limit(3 - sameCollection.length)
      : [];
  const { authorName, authorImage, ...article } = row;
  return { ...article, excerpt: row.excerpt || summary(row.body), author: authorName ? { name: authorName, image: authorImage } : null, collection, related: [...sameCollection, ...elsewhere] };
}

export async function helpCollectionBySlug(db: Db, workspaceId: string, slug: string) {
  const [c] = await db.select({ id: helpCollection.id, slug: helpCollection.slug, title: helpCollection.title, description: helpCollection.description, icon: helpCollection.icon }).from(helpCollection).where(and(eq(helpCollection.workspaceId, workspaceId), eq(helpCollection.slug, slug))).limit(1);
  if (!c) return null;
  const articles = await db
    .select({ id: helpArticle.id, slug: helpArticle.slug, title: helpArticle.title, excerpt: helpArticle.excerpt, body: bodyHead })
    .from(helpArticle)
    .where(and(published(workspaceId), eq(helpArticle.collectionId, c.id)))
    .orderBy(asc(helpArticle.position), asc(helpArticle.id));
  return { ...c, articles: articles.map(({ body, ...a }) => ({ ...a, excerpt: a.excerpt || summary(body, 140) })) };
}

export async function publishedHelpCount(db: Db, workspaceId: string): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)` }).from(helpArticle).where(published(workspaceId));
  return Number(row?.n ?? 0);
}
