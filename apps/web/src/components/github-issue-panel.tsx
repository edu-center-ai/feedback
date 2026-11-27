import { useRouter } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Button } from "@openheard/ui/components/button";
import { createGitHubIssue, linkGitHubIssue } from "@/functions/github-issues";
import { githubIssueCopy, githubIssueUrl, githubRepositories, githubRepository, type GitHubRepository } from "@/lib/github-issues";

export function GitHubIssuePanel({ post, integration }: {
  post: { id: number; title: string; body: string };
  integration: { configured: boolean; link: { repository: string; number: number | null } | null };
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"create" | "link" | null>(null);
  const [repository, setRepository] = useState<GitHubRepository>("edu");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { link } = integration;
  const repo = link ? githubRepository.parse(link.repository) : repository;
  const field = "w-full rounded-md border bg-card p-2 text-sm text-foreground";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      if (mode === "create" && !link) {
        const checked = githubIssueCopy.safeParse({ title: form.get("title"), description: form.get("description"), reviewed: form.get("reviewed") === "on" });
        if (!checked.success) throw new Error(checked.error.issues[0]?.message ?? "Nội dung không hợp lệ.");
        await createGitHubIssue({ data: { postId: post.id, repository: repo, copy: checked.data } });
      } else {
        await linkGitHubIssue({ data: { postId: post.id, repository: repo, number: Number(form.get("number")) } });
      }
      setMode(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không thể cập nhật liên kết GitHub.");
    } finally {
      await router.invalidate().finally(() => setBusy(false));
    }
  }

  return (
    <section className="grid gap-3 rounded-lg border bg-card p-3 text-sm" aria-label="GitHub">
      <h2 className="font-semibold">GitHub</h2>
      {link?.number ? (
        <>
          <a className="underline" href={githubIssueUrl(link.repository, link.number)} target="_blank" rel="noreferrer">edu-center-ai/{link.repository} #{link.number}</a>
          <p className="text-muted-foreground">Đã liên kết · Không tự đồng bộ trạng thái.</p>
        </>
      ) : <p className="text-muted-foreground">{link ? "Chưa xác nhận tạo issue. Kiểm tra kho trước khi liên kết lại; hệ thống không tự tạo lại." : "Chưa liên kết issue."}</p>}
      {!link?.number && !integration.configured ? <p>Chưa cấu hình GitHub App.</p> : null}
      {!link?.number && integration.configured ? (
        <>
          <div className="grid gap-2">
            {!link ? <Button variant="outline" aria-pressed={mode === "create"} disabled={busy} onClick={() => { setMode("create"); setError(""); }}>Tạo issue GitHub</Button> : null}
            <Button variant="outline" aria-pressed={mode === "link"} disabled={busy} onClick={() => { setMode("link"); setError(""); }}>Liên kết issue có sẵn</Button>
          </div>
          {mode && (mode === "link" || !link) ? (
            <form className="grid gap-2" onSubmit={submit} key={mode}>
              <label>Kho GitHub<select className={field} value={repo} disabled={!!link || busy} onChange={e => setRepository(githubRepository.parse(e.target.value))}>
                {githubRepositories.map(name => <option key={name} value={name}>edu-center-ai/{name}</option>)}
              </select></label>
              {mode === "create" ? (
                <>
                  <label>Tiêu đề<input name="title" className={field} defaultValue={post.title} required maxLength={256} /></label>
                  <label>Mô tả công khai<textarea name="description" className={field} defaultValue={post.body} maxLength={20_000} rows={5} /></label>
                  <label className="flex items-start gap-2"><input type="checkbox" name="reviewed" required /> Tôi đã xóa email, ghi chú riêng và mọi dữ liệu của trung tâm hoặc học viên khỏi nội dung gửi đi.</label>
                </>
              ) : <label>Số issue<input type="number" name="number" className={field} min={1} step={1} required /></label>}
              <Button type="submit" disabled={busy}>{busy ? "Đang xử lý…" : mode === "create" ? "Xác nhận tạo issue" : "Xác nhận liên kết"}</Button>
            </form>
          ) : null}
        </>
      ) : null}
      {error ? <p role="alert" className="text-destructive">{error}</p> : null}
    </section>
  );
}
