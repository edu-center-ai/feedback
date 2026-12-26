// What a new post starts with, so people say enough to act on. Plain text:
// posts are shown as written.
const QUESTIONS = ["Bạn muốn làm gì?", "Hiện tại bạn đang làm thế nào?", "Kết quả bạn mong muốn là gì?"];

export const POST_TEMPLATE = QUESTIONS.map((q) => `${q}\n\n`).join("\n");

// The body to save: questions nobody answered are dropped with their blanks.
export function withoutBlanks(body: string): string {
  const lines = body.split("\n");
  const kept = lines.filter((line, i) => {
    if (!QUESTIONS.includes(line.trim())) return true;
    const next = lines.slice(i + 1).find((l) => l.trim());
    return next !== undefined && !QUESTIONS.includes(next.trim());
  });
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
