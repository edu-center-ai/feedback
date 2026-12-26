import { describe, expect, it } from "vitest";

import { rankTitles, searchTerms } from "./fold";
import { POST_TEMPLATE, withoutBlanks } from "./post-template";

const posts = ["Điểm danh bằng mã QR", "Danh sách học viên theo lớp", "Ôn tập từ vựng", "Export danh sách lớp"].map((title, i) => ({ title, voteCount: i }));
const find = (q: string) => rankTitles(posts, q, 8).map((p) => p.title);

describe("rankTitles", () => {
  it("matches Vietnamese whatever the case or accents", () => {
    for (const q of ["ĐIỂM DANH", "diem danh", "điểm danh".normalize("NFD")]) expect(find(q), q).toEqual(["Điểm danh bằng mã QR"]);
  });

  it("wants two shared words from a longer title, one from a single word", () => {
    expect(find("Tôi muốn điểm danh cả lớp bằng mã QR")[0]).toBe("Điểm danh bằng mã QR");
    expect(find("Danh mục phòng học mới")).toEqual(["Danh sách học viên theo lớp"]);
    expect(find("exp")).toEqual(["Export danh sách lớp"]);
  });

  it("respects accents once both sides have them", () => {
    const rows = [{ title: "Xuất bảng điểm", voteCount: 0 }];
    expect(rankTitles(rows, "bảng điểm", 3)).toHaveLength(1);
    expect(rankTitles(rows, "bang diem", 3)).toHaveLength(1);
    expect(rankTitles(rows, "băng điếm", 3)).toHaveLength(0);
  });

  it("does not match inside a syllable", () => {
    expect(find("anh")).toEqual([]);
  });

  it("tells ôn from the English on", () => {
    expect(searchTerms("ôn tập on time")).toEqual(["ôn", "tập", "time"]);
  });
});

describe("withoutBlanks", () => {
  it("drops questions nobody answered", () => {
    expect(withoutBlanks(POST_TEMPLATE)).toBe("");
    const [first, , , second] = POST_TEMPLATE.split("\n");
    expect(withoutBlanks(POST_TEMPLATE.replace(`${second}\n`, `${second}\nGhi vào sổ`))).toBe(`${second}\nGhi vào sổ`);
    expect(withoutBlanks(`${first}\nMột\n\nHai`)).toBe(`${first}\nMột\n\nHai`);
  });
});
