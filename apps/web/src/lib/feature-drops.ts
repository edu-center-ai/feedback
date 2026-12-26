// In-app announcements: a changelog entry with audiences also shows inside the
// FlowCenter app, which reads them from /feature-drops.json (docs/feature-drops.md).
// Pure: the editor imports this too. Reads and checks are in feature-drops-db.ts.
import { z } from "zod";

// The same names the app uses for its own announcements.
export const AUDIENCES = ["center_admin", "teacher", "student"] as const;
export const AUDIENCE_LABELS: Record<(typeof AUDIENCES)[number], string> = { center_admin: "Center admins", teacher: "Teachers", student: "Students" };

export const UPLOAD = /^\/uploads\/([A-Za-z0-9_-]{16,32})$/;
// Shown to every viewer, so javascript: and data: never get through. A path
// may not start "//" or "/\": browsers read both as another site.
const HTTPS = /^https:\/\/[^\s\\]+$/;
const APP_PATH = /^\/(?![/\\])[^\s\\]*$/;

const optional = (max: number, valid: (s: string) => boolean = () => true, message?: string) =>
  z.string().trim().max(max).refine((s) => !s || valid(s), message).transform((s) => s || null).nullable().default(null);

export const dropSchema = z
  .object({
    audiences: z.array(z.enum(AUDIENCES)).default([]).transform((a) => [...new Set(a)]),
    imageUrl: optional(500, (s) => HTTPS.test(s) || UPLOAD.test(s), "Image must be an upload or an https:// address"),
    actionLabel: optional(40),
    actionUrl: optional(500, (s) => HTTPS.test(s) || APP_PATH.test(s), "Button link must start with https:// or /"),
    expiresAt: z.coerce.date().nullable().default(null),
  })
  .refine((d) => !d.actionLabel === !d.actionUrl, "A button needs both a label and a link");
export type Drop = z.input<typeof dropSchema>;

// The same fields as the HTTP API and MCP name them.
export const dropInput = {
  audiences: z.array(z.enum(AUDIENCES)).optional().describe("Also announce it inside the FlowCenter app to these people; [] keeps it on the hub only"),
  image_url: z.string().max(500).nullable().optional().describe("Announcement image, an https:// address; null clears it"),
  action_label: z.string().max(40).nullable().optional().describe("Announcement button text; needs action_url"),
  action_url: z.string().max(500).nullable().optional().describe("Where the button goes: https://... or a path in the app such as /teacher/dashboard"),
  expires_at: z.string().nullable().optional().describe("ISO date after which the app stops showing it; null for never"),
};

// Undefined when the caller named none of the fields, so an entry keeps what
// it has. Named fields replace `current`, the rest carry over.
export function dropFromInput(input: Record<string, unknown>, current?: { audiences: string[] | null; imageUrl: string | null; actionLabel: string | null; actionUrl: string | null; expiresAt: Date | null }): Drop | undefined {
  if (!Object.keys(dropInput).some((k) => input[k] !== undefined)) return undefined;
  const pick = (key: keyof typeof dropInput, old: unknown) => (input[key] === undefined ? old : input[key]);
  return {
    audiences: pick("audiences", current?.audiences ?? []),
    imageUrl: pick("image_url", current?.imageUrl ?? null),
    actionLabel: pick("action_label", current?.actionLabel ?? null),
    actionUrl: pick("action_url", current?.actionUrl ?? null),
    expiresAt: pick("expires_at", current?.expiresAt ?? null),
  } as Drop;
}
