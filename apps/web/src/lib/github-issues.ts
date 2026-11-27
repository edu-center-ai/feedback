import { z } from "zod";

export const githubRepositories = ["edu", "website", "feedback"] as const;
export type GitHubRepository = (typeof githubRepositories)[number];
export const githubRepository = z.enum(githubRepositories);

export function githubIssueUrl(repository: string, number: number) {
  return `https://github.com/edu-center-ai/${repository}/issues/${number}`;
}

// Copy only the reviewed title and public description. Don't accept comments,
// author metadata, attachments or any other field from the feedback record.
export const githubIssueCopy = z.object({
  title: z.string().trim().min(1).max(256),
  description: z.string().trim().max(20_000),
  reviewed: z.literal(true),
}).refine(({ title, description }) => !/@|mailto:|&#(?:0*64|x0*40);|&commat;|%40/i.test(`${title}\n${description}`), {
  message: "Hãy xóa địa chỉ email và ký tự @ trước khi gửi sang GitHub.",
});
