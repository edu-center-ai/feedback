# In-app announcements

A changelog entry can also be shown inside the FlowCenter app. In Dashboard > Changelog, tick who should see it under "Show in the FlowCenter app", then add an image, a button and an end date if useful. An entry with nobody ticked stays on the hub only.

Agents set the same fields through MCP (`draft_changelog`, `update_changelog`) or `POST /api/v1/changelog`: `audiences`, `image_url`, `action_label`, `action_url`, `expires_at`.

## Reading them from the app

`GET /feature-drops.json` returns published, unexpired announcements, newest first, at most 20:

```json
{
  "drops": [
    {
      "id": 12,
      "title": "Điểm danh nhanh bằng mã QR",
      "body": "Markdown text",
      "version": null,
      "audiences": ["center_admin", "teacher"],
      "imageUrl": "https://.../uploads/...",
      "actionLabel": "Mở điểm danh",
      "actionUrl": "/attendance",
      "publishedAt": "2026-12-26T04:51:52.616Z",
      "expiresAt": null
    }
  ]
}
```

- No key is needed. Every entry here is already public on the changelog, so never put center or student data in one. `audiences` decides who the app shows it to; it is not access control.
- Call it from the app's server and keep a copy, so the app still works when the hub is down. Answers may be up to a minute old. Send nothing about the viewer.
- `id` never changes, and `publishedAt` stays the same when a published entry is edited. The app keeps its own "seen" state by `id`.
- `actionUrl` is an `https://` address or a path inside the app.
- `body` is markdown. Render it as text or sanitized markup, never as raw HTML.
