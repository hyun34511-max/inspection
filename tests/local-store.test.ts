import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { LOCAL_DB } from "@/lib/local/db";
import {
  createRound,
  dashboard,
  deleteRound,
  listTargets,
  loadShell,
  resetBrowserDb,
  saveResult,
  saveUpload,
  uploadFootprint,
} from "@/lib/local/store";

const sample = {
  file: new Blob(["x"]),
  fileName: "a.xlsx",
  sheetName: "Sheet1",
  headerRow: 1,
  headers: ["주소", "점검지명"],
  columnMap: { address: "주소", addressAlt: null, name: "점검지명", key: null },
  rows: [{ rowNo: 2, data: { 주소: "서울 종로구 세종대로 209", 점검지명: "가나다" } }],
};

async function wipe() {
  await resetBrowserDb();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(LOCAL_DB);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error("delete"));
    req.onblocked = () => resolve();
  });
}

async function currentId() {
  return (await loadShell()).current?.id ?? "";
}

beforeEach(wipe);

describe("브라우저 저장소", () => {
  it("잘못된 회차 번호는 거절한다", async () => {
    await createRound("1차");
    await expect(deleteRound("invalid")).resolves.toHaveProperty("error");
    expect((await loadShell()).rounds).toHaveLength(1);
  });

  it("잠긴 회차는 삭제하지 않는다", async () => {
    await createRound("잠금");
    const id = await currentId();
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(LOCAL_DB);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("rounds", "readwrite");
      const get = tx.objectStore("rounds").get(id);
      get.onsuccess = () => { tx.objectStore("rounds").put({ ...get.result, locked: true }); };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    await expect(deleteRound(id)).resolves.toHaveProperty("error");
    expect(await getRoundName(id)).toBe("잠금");
  });

  it("삭제한 회차만 지우고 다른 회차의 점검지는 남긴다", async () => {
    await createRound("남길 회차");
    const keep = await currentId();
    await saveUpload({ roundId: keep, ...sample });
    await createRound("지울 회차");
    const drop = await currentId();
    await saveUpload({ roundId: drop, ...sample, rows: [{ rowNo: 2, data: { 주소: "부산", 점검지명: "지움" } }] });
    await expect(deleteRound(drop)).resolves.toEqual({ ok: true });
    const shell = await loadShell();
    expect(shell.rounds.map((round) => round.id)).toEqual([keep]);
    expect(shell.current?.id).toBe(keep);
    expect(await uploadFootprint(keep)).toMatchObject({ targets: 1, results: 0, photos: 0 });
    expect(await listTargets(drop)).toEqual([]);
  });

  it("다시 올리면 이전 점검지와 결과를 지우고 새 행만 남긴다", async () => {
    await createRound("덮어쓰기");
    const roundId = await currentId();
    await saveUpload({ roundId, ...sample });
    const [target] = await listTargets(roundId);
    await saveResult({ targetId: target.id, status: "done", resultText: "이상 없음", keep: [], photos: [] });
    expect((await dashboard(roundId)).counts.done).toBe(1);
    const again = await saveUpload({
      roundId,
      ...sample,
      rows: [
        { rowNo: 2, data: { 주소: "", 점검지명: "빈 주소" } },
        { rowNo: 3, data: { 주소: "대구", 점검지명: "둘째" } },
      ],
    });
    expect(again).toMatchObject({ inserted: 2, emptyAddress: 1 });
    expect(await uploadFootprint(roundId)).toMatchObject({ targets: 2, results: 0 });
    expect((await dashboard(roundId)).counts).toMatchObject({ done: 0, incomplete: 2 });
  });
});

async function getRoundName(id: string) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(LOCAL_DB);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const name = await new Promise<string>((resolve, reject) => {
    const tx = db.transaction("rounds", "readonly");
    const get = tx.objectStore("rounds").get(id);
    get.onsuccess = () => resolve(get.result?.name ?? "");
    get.onerror = () => reject(get.error);
  });
  db.close();
  return name;
}
