import { describe, expect, it } from "vitest";
import { progressPercent } from "@/lib/targets/progress";

describe("progressPercent", () => {
  it("완료만 진행률에 넣음", () => expect(progressPercent({ done: 1, incomplete: 1, on_hold: 1 })).toBe(33.3));
  it("점검지가 없으면 0", () => expect(progressPercent({ done: 0, incomplete: 0, on_hold: 0 })).toBe(0));
  it("모두 완료면 100", () => expect(progressPercent({ done: 30, incomplete: 0, on_hold: 0 })).toBe(100));
});
