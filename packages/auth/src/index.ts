import { createDb } from "@openheard/db";
import * as schema from "@openheard/db/schema/auth";
import { membership } from "@openheard/db/schema/feedback";
import { env } from "@openheard/env/server";
import { APIError, betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { magicLink } from "better-auth/plugins";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { and, eq } from "drizzle-orm";

import { accessConfigFrom, cloudflareAccess } from "./cloudflare-access";
import { createKvSecondaryStorage, type KV } from "./kv-secondary-storage";

// Self-hosters send from their own Email Sending domain via EMAIL_FROM / EMAIL_FROM_NAME.
function authFrom() {
  const vars = env as unknown as { EMAIL_FROM?: string; EMAIL_FROM_NAME?: string };
  return vars.EMAIL_FROM
    ? { email: vars.EMAIL_FROM, name: vars.EMAIL_FROM_NAME || "openheard" }
    : { email: "hello@openheard.com", name: "openheard" };
}

async function authSendEmail(to: string, subject: string, html: string, text: string) {
  try {
    if ((env as any).EMAIL) {
      const replyTo = (env as unknown as { EMAIL_REPLY_TO?: string }).EMAIL_REPLY_TO;
      const result = await (env as any).EMAIL.send({ to, from: authFrom(), subject, html, text, ...(replyTo ? { replyTo } : {}) });
      console.log(`[auth] email sent: ${subject} → ${to}`, result?.messageId ?? "");
    } else {
      console.log(`[auth] ${subject} → ${to}\n  ${text.replace(/\n/g, "\n  ")}`);
    }
  } catch (err: any) {
    console.error("[auth] email send failed:", err.message ?? err);
  }
}

// The demo workspace signs everyone into one shared account. Its cookies get
// their own name and stay host-only, so entering the demo cannot overwrite a
// real login that spans the root domain.
export const DEMO_COOKIE_PREFIX = "openheard-demo";

export function createAuth(opts?: { demo?: boolean }) {
  const db = createDb();
  // Browsers refuse Domain=localhost cookies, so cross-subdomain sessions only
  // apply on a real root domain. Locally you sign in per subdomain.
  const raw = (env as unknown as { ROOT_DOMAIN?: string }).ROOT_DOMAIN;
  const rootDomain = raw && raw !== "localhost" ? raw : undefined;

  const googleId = (env as unknown as { GOOGLE_CLIENT_ID?: string }).GOOGLE_CLIENT_ID;
  const googleSecret = (env as unknown as { GOOGLE_CLIENT_SECRET?: string }).GOOGLE_CLIENT_SECRET;

  const kvStore = (env as unknown as { CACHE?: KV }).CACHE;

  // The demo is one shared account; an Access identity never signs into it.
  const access = opts?.demo ? null : accessConfigFrom(env as unknown as { CF_ACCESS_TEAM_DOMAIN?: string; CF_ACCESS_AUD?: string });

  return betterAuth({
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema: schema,
    }),
    ...(kvStore ? { secondaryStorage: createKvSecondaryStorage(kvStore) } : {}),
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      storage: kvStore ? "secondary-storage" : "memory",
      customRules: {
        "/sign-in/*": { window: 60, max: 5 },
        "/magic-link/*": { window: 60, max: 5 },
        "/sign-up/*": { window: 600, max: 3 },
      },
    },
    advanced: {
      ...(opts?.demo ? { cookiePrefix: DEMO_COOKIE_PREFIX } : rootDomain ? { crossSubDomainCookies: { enabled: true, domain: "." + rootDomain } } : {}),
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"],
      },
    },
    session: {
      cookieCache: {
        enabled: true,
        maxAge: 300,
      },
    },
    trustedOrigins: [env.BETTER_AUTH_URL, ...(raw ? [`https://*.${raw}`, `http://*.${raw}`, `http://*.${raw}:*`] : [])],
    ...(googleId && googleSecret
      ? { socialProviders: { google: { clientId: googleId, clientSecret: googleSecret } } }
      : {}),
    // Password sign-ups get a verify link. Until it is clicked the address
    // is unproven, so workspace emails (status, changelog) skip it.
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await authSendEmail(
          user.email,
          "Xác nhận địa chỉ email FlowCenter",
          `<p>Xác nhận địa chỉ email của bạn.</p><p><a href="${url}">${url}</a></p>`,
          `Xác nhận địa chỉ email: ${url}`,
        );
      },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      sendResetPassword: async ({ user, url }) => {
        await authSendEmail(
          user.email,
          "Đặt lại mật khẩu FlowCenter",
          `<p>Đặt lại mật khẩu. Liên kết hết hạn sau 1 giờ.</p><p><a href="${url}">${url}</a></p>`,
          `Đặt lại mật khẩu: ${url}`,
        );
      },
    },
    user: {
      additionalFields: {
        role: { type: "string", input: false, defaultValue: "member" },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (u) => {
            const [admin] = await db.select({ id: membership.userId }).from(membership)
              .where(and(eq(membership.workspaceId, "default"), eq(membership.role, "admin"))).limit(1);
            if (!admin) throw new APIError("FORBIDDEN", { message: "Bảng góp ý chưa mở đăng ký." });
            return { data: { ...u, role: "member" } };
          },
          after: async (u) => {
            await db
              .insert(membership)
              .values({ workspaceId: "default", userId: u.id, role: "member" })
              .onConflictDoNothing();
          },
        },
      },
    },
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL || undefined,
    plugins: [
      cloudflareAccess(access),
      magicLink({
        sendMagicLink: async ({ email, url }, ctx?) => {
          let link = url;
          // Better Auth builds the link from baseURL (the apex). Rewrite the
          // origin to the workspace subdomain that actually made the request so
          // the verify redirect lands on the correct host.
          if (ctx?.request?.url) {
            const reqOrigin = new URL(ctx.request.url).origin;
            const baseOrigin = new URL(ctx.context.baseURL).origin;
            if (reqOrigin !== baseOrigin) {
              link = url.replace(baseOrigin, reqOrigin);
            }
          }
          await authSendEmail(
            email,
            "Liên kết đăng nhập FlowCenter",
            `<p>Đăng nhập vào FlowCenter. Liên kết hết hạn sau 5 phút.</p><p><a href="${link}">${link}</a></p>`,
            `Đăng nhập: ${link}`,
          );
        },
      }),
      // Must stay last: it forwards cookies the plugins above set.
      tanstackStartCookies(),
    ],
  });
}

export { sessionForRequest } from "./cloudflare-access";
