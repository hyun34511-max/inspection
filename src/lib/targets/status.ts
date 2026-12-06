// 점검 상태 3가지와 지도·목록에서 쓰는 색. 색만으로 구분하지 않도록 글자(short)도 함께 표시합니다.
export type TargetStatus = "done" | "incomplete" | "on_hold";

export const STATUS_META: Record<TargetStatus, { label: string; short: string; color: string }> = {
  done: { label: "완료", short: "완", color: "#16a34a" },
  incomplete: { label: "미완료", short: "미", color: "#ea580c" },
  on_hold: { label: "보류", short: "보", color: "#6b7280" },
};

export const STATUS_ORDER: TargetStatus[] = ["done", "incomplete", "on_hold"];
