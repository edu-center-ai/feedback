import { createClient } from "@libsql/client";
import * as schema from "@openheard/db/schema/index";
import { drizzle } from "drizzle-orm/libsql";
import { readFileSync, readdirSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ db: vi.fn(), create: vi.fn(), check: vi.fn(), installation: vi.fn() }));
vi.mock("@openheard/db", async () => ({ ...await import("@openheard/db/schema/index"), createDb: mock.db }));
vi.mock("@/lib/github-app.server", () => ({ githubInstallation: mock.installation, feedbackBacklink: (id: number) => `https://feedback.example.test/p/${id}` }));
vi.mock("@tanstack/react-start", () => ({
  createMiddleware: () => ({ server: vi.fn() }),
  createServerFn: () => ({ middleware: () => ({ validator: (validate: (value: unknown) => unknown) => ({
    handler: (handle: (value: unknown) => unknown) => async ({ data, context }: { data: unknown; context: unknown }) =>
      handle({ data: validate(data), context }),
  }) }) }),
}));

import { createGitHubIssue, linkGitHubIssue } from "./github-issues";
import { githubInstallation } from "@/lib/github-app.server";

const migrations = new URL("../../../../packages/db/migrations/", import.meta.url);
const context = { workspace: { id: "default", requireApproval: true }, user: { id: "admin", role: "admin" } };
const data = { postId: 1, repository: "edu" as const, copy: { title: "Better search", description: "Search by year", reviewed: true as const } };

beforeEach(async () => {
  vi.resetAllMocks();
  vi.mocked(githubInstallation).mockResolvedValue({ create: mock.create, check: mock.check });
  const client = createClient({ url: ":memory:" });
  for (const file of readdirSync(migrations).filter(f => f.endsWith(".sql")).sort()) {
    await client.executeMultiple(readFileSync(new URL(file, migrations), "utf8"));
  }
  const db = drizzle(client, { schema });
  mock.db.mockReturnValue(db);
  await db.insert(schema.workspace).values({ id: "default" }).onConflictDoNothing();
  await db.insert(schema.board).values({ id: "ideas", name: "Ideas" });
  await db.insert(schema.post).values({ id: 1, boardId: "ideas", title: "Private by mistake", body: "student@example.test" });
});

it("concurrent creates and later retries persist one issue, exporting only reviewed copy", async () => {
  mock.create.mockResolvedValue(42);
  await Promise.all([createGitHubIssue({ data, context } as never), createGitHubIssue({ data, context } as never)]);
  await expect(createGitHubIssue({ data, context } as never)).resolves.toMatchObject({ repository: "edu", number: 42 });
  expect(mock.create.mock.calls).toEqual([["Better search", "Search by year\n\n[Góp ý trên FlowCenter](https://feedback.example.test/p/1)"]]);
});

it("holds uncertain results without retrying and allows only checked same-repo reconciliation", async () => {
  mock.create.mockRejectedValue(new Error("connection lost after send"));
  await expect(createGitHubIssue({ data, context } as never)).rejects.toThrow("connection lost");
  await expect(createGitHubIssue({ data, context } as never)).resolves.toMatchObject({ number: null });
  expect(mock.create).toHaveBeenCalledTimes(1);
  const issue = { postId: 1, repository: "edu", number: 87 };
  await expect(linkGitHubIssue({ data: issue, context } as never)).rejects.toThrow("hai phút");
  await mock.db().update(schema.githubIssue).set({ startedAt: new Date(Date.now() - 180_000) });
  await expect(linkGitHubIssue({ data: { ...issue, repository: "website" }, context } as never)).rejects.toThrow();
  await expect(linkGitHubIssue({ data: issue, context } as never)).resolves.toMatchObject({ number: 87 });
  expect(mock.check.mock.calls).toEqual([[87]]);
});

it("blocks members, unapproved repositories and identifying copy before contacting GitHub", async () => {
  await expect(createGitHubIssue({ data, context: { ...context, user: { role: "member" } } } as never)).rejects.toThrow();
  await expect(createGitHubIssue({ data: { ...data, repository: "other" }, context } as never)).rejects.toThrow();
  await expect(createGitHubIssue({ data: { ...data, copy: { ...data.copy, description: "Email me: student&#64;example.test" } }, context } as never)).rejects.toThrow();
  expect(mock.installation).not.toHaveBeenCalled();
});
