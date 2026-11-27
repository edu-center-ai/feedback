import { createSign } from "node:crypto";
import { env } from "@openheard/env/server";
import { z } from "zod";
import type { GitHubRepository } from "./github-issues";

function settings() {
  const { GITHUB_APP_ID: appId, GITHUB_INSTALLATION_ID: installationId, GITHUB_APP_PRIVATE_KEY: key } = env as unknown as Record<string, string | undefined>;
  return appId && /^\d+$/.test(appId) && installationId && /^\d+$/.test(installationId) && key
    ? { appId, installationId, key }
    : null;
}

export const githubAppConfigured = () => settings() !== null;

export function feedbackBacklink(postId: number) {
  const origin = new URL(env.BETTER_AUTH_URL);
  if (origin.protocol !== "https:") throw new Error("Cần URL HTTPS công khai cho bảng góp ý.");
  return new URL(`/p/${postId}`, origin).href;
}

async function request(path: string, token: string, body?: unknown) {
  const response = await fetch(`https://api.github.com${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "FlowCenter-Feedback",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`GitHub trả về HTTP ${response.status}.`);
  return response.json();
}

export async function githubInstallation(repository: GitHubRepository, access: "read" | "write") {
  const config = settings();
  if (!config) throw new Error("GitHub App chưa được cấu hình.");
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iss: config.appId, iat: now - 60, exp: now + 540 })}`;
  const signed = `${claims}.${createSign("RSA-SHA256").update(claims).sign(config.key, "base64url")}`;
  const { token } = z.object({ token: z.string().min(1) }).parse(await request(`/app/installations/${config.installationId}/access_tokens`, signed, {
    repositories: [repository], permissions: { issues: access },
  }));
  const issues = `/repos/edu-center-ai/${repository}/issues`;
  const issue = z.object({ number: z.number().int().positive(), pull_request: z.unknown().optional() });
  return {
    async create(title: string, body: string) {
      return issue.parse(await request(issues, token, { title, body })).number;
    },
    async check(number: number) {
      const found = issue.parse(await request(`${issues}/${number}`, token));
      if (found.pull_request || found.number !== number) throw new Error("Số đã nhập không phải issue trong kho đã chọn.");
    },
  };
}
