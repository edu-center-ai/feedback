# Deploy FlowCenter feedback

This AGPLv3 fork keeps OpenHeard's board, roadmap and changelog in a single workspace backed by its own Worker, D1, KV and private R2. Do not connect it to edu's database, authentication, or integrations that send tenant or student data. Do not use the upstream widget in edu: the checked-in loader has no separate MIT grant. Use plain links instead.

1. Publish the corresponding source, keeping the upstream license and notices, then set `SOURCE_URL` to a public URL for the exact deployed revision. Keep that revision accessible for as long as it is offered to users.
2. Set `BETTER_AUTH_URL` to `https://flowcenter-feedback.zura-tran.workers.dev`. Do not route a `flowcenter.vn` subdomain to this Worker while edu issues `.flowcenter.vn` cookies. Leave `ROOT_DOMAIN`, Google OAuth and any Access-based automatic sign-in unset.
3. Enable R2 and Cloudflare Email Sending on the intended account. Set `EMAIL_FROM` to the approved address on a verified sending domain. Put a generated `BETTER_AUTH_SECRET` in a secret store and inject it at deploy time; do not commit `.env` or share the secret in chat. Deploy with the pinned Bun/Alchemy setup in the README, using only the `prod` stage. Leave `FLOWCENTER_PUBLIC=false` so neither the stable URL nor version previews are enabled.
4. Apply `packages/infra/flowcenter-board.sql` to the **new feedback D1**, once. In the same database, insert a user for the approved, controlled admin email (lowercased) with a random ID, name, `email_verified = 0` and `role = 'admin'`. Insert the matching `membership` row with `workspace_id = 'default'`, the same `user_id` and `role = 'admin'`. Do not store a bootstrap password. Only then redeploy with `FLOWCENTER_PUBLIC=true`, sign in through the email link, and verify `/dashboard` as that account. Public signup cannot create users before the default workspace has an admin, and it creates only members afterward.
5. Verify email delivery, ordinary signup, posting, voting, commenting, roadmap status changes and changelog publication. Check the public source link and confirm that only the intended board is present. Then set `VITE_FLOWCENTER_FEEDBACK_ORIGIN` in the edu and website frontend builds to enable their links.

## Deploy from GitHub Actions

Run the `deploy` workflow on the `flowcenter-feedback` branch; it skips every other branch. It keeps the site public unless you untick **Keep the site online**. It stops before touching Cloudflare when one of these repository settings is missing:

- Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `BETTER_AUTH_SECRET` and `FEEDBACK_GITHUB_APP_PRIVATE_KEY` (the full PEM, with its BEGIN and END lines).
- Variable: `EMAIL_FROM`.

`BETTER_AUTH_SECRET` must be the value already in use. A new one signs everyone out.

## Optional GitHub issue linking

An organization owner can register a dedicated private GitHub App under the `edu-center-ai` organization, disable webhooks, grant repository **Issues: read and write** (plus mandatory **Metadata: read**), and install it on only `edu`, `website`, and `feedback`. Do not grant access to contents, pull requests, organization data, or other repositories. Supply the App ID and installation ID as `GITHUB_APP_ID` and `GITHUB_INSTALLATION_ID`. Inject the raw PEM as `GITHUB_APP_PRIVATE_KEY` through a secure deployment secret, never chat or Git. Alchemy binds the key as a Worker secret. No user token, OAuth callback, or webhook is needed.

Only feedback admins can link issues, and only on published posts. Confirm the edited title and description contain no personal, center or student data before sending, especially when the destination is public. No notes, comments, attachments or author fields are sent. If creation returns an uncertain result, check the listed repository for an issue with the feedback backlink. After two minutes, link the verified existing issue; the app intentionally does not repeat the create request. If GitHub definitively did not create an issue, verify that with a repository admin before clearing the corresponding unlinked claim in D1 or creating an issue manually. No GitHub changes automatically alter feedback status.
