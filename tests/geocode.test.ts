import { describe, expect, it } from "vitest";
import { geocode, type KakaoFetch } from "../src/lib/geocode/kakao";

const doc = (name: string, x: number, y: number) => ({ address_name: name, x: String(x), y: String(y) });

describe("좌표 변환 판정 (카카오 응답을 흉내)", () => {
  it("결과 1개면 성공", async () => {
    const f: KakaoFetch = async () => [doc("서울 종로구 세종대로 209", 126.977, 37.5759)];
    const r = await geocode("서울 종로구 세종대로 209", f);
    expect(r.status).toBe("success");
  });
  it("멀리 떨어진 결과가 여럿이면 후보 여러 개", async () => {
    const f: KakaoFetch = async () => [doc("A", 126.97, 37.57), doc("B", 129.07, 35.17)];
    const r = await geocode("중앙로 1", f);
    expect(r.status).toBe("multiple");
  });
  it("전체 주소로 못 찾으면 층·호를 떼고 다시 찾는다", async () => {
    const calls: string[] = [];
    const f: KakaoFetch = async (path, q) => {
      calls.push(q);
      return q === "서울 강남구 테헤란로 152" && path.includes("address") ? [doc("ok", 127.03, 37.5)] : [];
    };
    const r = await geocode("서울 강남구 테헤란로 152, 3층", f);
    expect(r.status).toBe("success");
    expect(calls[0]).toBe("서울 강남구 테헤란로 152, 3층");
  });
  it("주소·장소 모두 없으면 실패, 빈 주소도 실패", async () => {
    const f: KakaoFetch = async () => [];
    expect((await geocode("없는주소 999", f)).status).toBe("failed");
    expect((await geocode("   ", f)).status).toBe("failed");
  });
  it("주소로 못 찾고 장소 검색으로만 찾으면 확인 필요(후보)로 둔다", async () => {
    const f: KakaoFetch = async (path) => (path.includes("keyword") ? [{ place_name: "행복식당", road_address_name: "서울 어딘가", x: "127", y: "37" }] : []);
    const r = await geocode("행복식당 앞", f);
    expect(r.status).toBe("multiple");
  });
});
