INSERT INTO workspace (id, name, tagline, theme, accent, logo_url, website, who_can_post)
VALUES ('default', 'FlowCenter — Góp ý & Cập nhật', 'Chia sẻ ý tưởng và theo dõi các cập nhật của FlowCenter. Vui lòng không đăng thông tin cá nhân hoặc dữ liệu của trung tâm và học viên.', 'light', '#5a4fe0', '/flowcenter-logo.svg', 'https://flowcenter.vn', 'members')
ON CONFLICT (id) DO UPDATE SET name = excluded.name, tagline = excluded.tagline,
  theme = excluded.theme, accent = excluded.accent, logo_url = excluded.logo_url,
  website = excluded.website, who_can_post = excluded.who_can_post;

INSERT INTO board (id, workspace_id, name, description)
VALUES ('gop-y', 'default', 'Góp ý sản phẩm', 'Đề xuất cải tiến cho FlowCenter.')
ON CONFLICT (id) DO NOTHING;

INSERT INTO status (workspace_id, key, label, color, kind, position, on_roadmap) VALUES
  ('default', 'open', 'Mới', '#f2b53d', 'open', 0, 0),
  ('default', 'review', 'Đang xem xét', '#b08cff', 'review', 1, 1),
  ('default', 'planned', 'Đã lên kế hoạch', '#f2b53d', 'planned', 2, 1),
  ('default', 'progress', 'Đang thực hiện', '#6e8bff', 'progress', 3, 1),
  ('default', 'done', 'Đã phát hành', '#3ecf8e', 'done', 4, 1),
  ('default', 'closed', 'Đã đóng', '#7a7a85', 'closed', 5, 0)
ON CONFLICT (workspace_id, key) DO UPDATE SET label = excluded.label;
