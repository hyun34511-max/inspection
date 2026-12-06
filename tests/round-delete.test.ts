import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteRound } from "@/actions/rounds";

const mocks = vi.hoisted(() => ({
  db: vi.fn(), revalidate: vi.fn(), getCookie: vi.fn(), deleteCookie: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ db: mocks.db }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: mocks.getCookie, delete: mocks.deleteCookie }) }));

const id = "01234567-89ab-cdef-0123-456789abcdef";

function fixture({ locked = false, deleteFails = false, storageFails = false } = {}) {
  const photo = `${id}/target/photo.jpg`;
  const upload = `${id}/batch/original.xlsx`;
  const checklist = `${id}/checklist/file.hwpx`;
  const deleteWhere = vi.fn().mockReturnThis();
  const deleteRow = vi.fn(() => ({
    eq: deleteWhere, select: vi.fn().mockReturnThis(),
    maybeSingle: async () => deleteFails ? { data: null, error: {} } : { data: { id }, error: null },
  }));
  const files = (data: object[]) => ({ select: () => ({ eq: () => ({ order: () => ({ range: async () => ({ data, error: null }) }) }) }) });
  const remove = vi.fn(async (_paths: string[]) => ({ error: storageFails ? {} : null }));
  const storage = vi.fn(() => ({ remove }));
  mocks.db.mockReturnValue({
    from: vi.fn((table: string) => {
      if (table === "rounds") return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id, locked }, error: null }) }) }), delete: deleteRow,
      };
      if (table === "checklist_templates") return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { file_path: checklist }, error: null }) }) }),
      };
      return table === "result_photos" ? files([{ storage_path: photo }, { storage_path: "other/target/photo.jpg" }]) : files([{ file_path: upload }]);
    }),
    storage: { from: storage },
  });
  return { deleteRow, deleteWhere, storage, remove, photo, upload, checklist };
}

beforeEach(() => vi.resetAllMocks());

describe("회차 삭제", () => {
  it("잘못된 회차 번호로는 저장된 내용에 접근하지 않는다", async () => {
    await expect(deleteRound("invalid")).resolves.toHaveProperty("error");
    expect(mocks.db).not.toHaveBeenCalled();
  });

  it("잠긴 회차는 삭제하지 않는다", async () => {
    const { deleteRow } = fixture({ locked: true });
    await expect(deleteRound(id)).resolves.toHaveProperty("error");
    expect(deleteRow).not.toHaveBeenCalled();
  });

  it("삭제한 회차의 파일과 선택 상태만 정리한다", async () => {
    const { deleteWhere, storage, remove, photo, upload, checklist } = fixture();
    mocks.getCookie.mockReturnValue({ value: id });
    await expect(deleteRound(id)).resolves.toEqual({ ok: true });
    expect(deleteWhere.mock.calls).toEqual([["id", id], ["locked", false]]);
    expect(storage.mock.calls).toEqual([["photos"], ["uploads"]]);
    expect(remove.mock.calls).toEqual([[[photo]], [[checklist, upload]]]);
    expect(mocks.deleteCookie).toHaveBeenCalledWith("round_id");
    expect(mocks.revalidate).toHaveBeenCalledWith("/", "layout");
  });

  it("회차 삭제가 실패하면 파일을 남긴다", async () => {
    const { remove } = fixture({ deleteFails: true });
    await expect(deleteRound(id)).resolves.toHaveProperty("error");
    expect(remove).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("첨부 파일 정리에 실패하면 삭제 성공과 함께 경고를 반환한다", async () => {
    fixture({ storageFails: true });
    await expect(deleteRound(id)).resolves.toMatchObject({ ok: true, warning: expect.any(String) });
  });
});
