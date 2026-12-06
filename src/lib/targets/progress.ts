import type { TargetStatus } from "./status";

// 진행률 = 완료 ÷ 전체 × 100 (보류·미완료는 넣지 않음). 소수 첫째 자리까지
export function progressPercent(c: Record<TargetStatus, number>) {
  const total = c.done + c.incomplete + c.on_hold;
  return total ? Math.round((c.done / total) * 1000) / 10 : 0;
}
