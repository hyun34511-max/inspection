import { describe, expect, it } from "vitest";
import { haversine, optimizeOpenPath } from "../src/lib/route/optimize";

describe("optimizeOpenPath", () => {
  it("출발지는 맨 앞에 고정", () => {
    const pts = [5, 1, 9, 3, 7];
    const cost = pts.map((a) => pts.map((b) => Math.abs(a - b)));
    const o = optimizeOpenPath(cost);
    expect(o[0]).toBe(0);
    expect(new Set(o).size).toBe(pts.length);
  });
  it("일직선 위 점들은 한쪽 끝까지 갔다가 되돌아오는 최단 순서", () => {
    const pts = [0, 4, 1, 3, 2]; // 출발 0, 나머지 1~4
    const cost = pts.map((a) => pts.map((b) => Math.abs(a - b)));
    expect(optimizeOpenPath(cost).map((i) => pts[i])).toEqual([0, 1, 2, 3, 4]);
  });
  it("교차하는 경로를 2-opt 로 풀어 최근접 이웃보다 짧거나 같음", () => {
    const P = [[0, 0], [1, 0], [3, 0], [2, 1], [2, -1], [4, 0]];
    const d = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const cost = P.map((a) => P.map((b) => d(a, b)));
    const o = optimizeOpenPath(cost);
    const len = o.slice(1).reduce((s, v, i) => s + cost[o[i]][v], 0);
    expect(len).toBeLessThanOrEqual(1 + d([1, 0], [2, -1]) + d([2, -1], [3, 0]) + d([3, 0], [2, 1]) + d([2, 1], [4, 0]) + 1e-9);
  });
  it("직선거리 계산 (서울시청 → 광화문 약 1km)", () => {
    const m = haversine({ lat: 37.5663, lng: 126.9779 }, { lat: 37.5759, lng: 126.977 });
    expect(m).toBeGreaterThan(900);
    expect(m).toBeLessThan(1200);
  });
});
