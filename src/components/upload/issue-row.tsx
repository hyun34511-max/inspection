"use client";
import { useState } from "react";
import { LocationPicker } from "@/components/map/location-picker";
import { fixAddress } from "@/lib/local/geocode";
import { pickCandidate } from "@/lib/local/store";

type Cand = { label: string; lat: number; lng: number };
export type Issue = {
  id: string;
  row_no: number | null;
  name: string | null;
  address_raw: string | null;
  address_alt: string | null;
  geocode_status: "failed" | "multiple" | "pending";
  geocode_message: string | null;
  geocode_candidates: Cand[] | null;
};

export function IssueRow({ issue, center, onChanged }: { issue: Issue; center: { lat: number; lng: number } | null; onChanged: () => void }) {
  const [picking, setPicking] = useState(false);
  const [addr, setAddr] = useState(issue.address_raw ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function run(work: () => Promise<{ error?: string; status?: string; target?: { geocode_message: string | null } | null }>) {
    setBusy(true);
    setMsg(null);
    const json: { error?: string; status?: string; target?: { geocode_message: string | null } | null } = await work().catch(() => ({ error: "저장하지 못했습니다." }));
    setBusy(false);
    if (json.error) return setMsg(json.error);
    if (json.status === "failed") setMsg(json.target?.geocode_message ?? "여전히 찾지 못했습니다.");
    onChanged();
  }

  const failed = issue.geocode_status === "failed";
  return (
    <li className="rounded-2xl border border-gray-200/70 bg-white p-5 shadow-card">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${failed ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>
          {failed ? "변환 실패" : "후보 여러 개"}
        </span>
        <span className="font-medium">{issue.name || "(이름 없음)"}</span>
        {issue.row_no && <span className="text-xs text-gray-500">엑셀 {issue.row_no}행</span>}
      </div>
      {issue.geocode_message && <p className="mt-1 text-sm text-gray-600">{issue.geocode_message}</p>}
      {issue.address_alt && <p className="mt-1 text-xs text-gray-500">보조 주소: {issue.address_alt}</p>}

      {!failed && issue.geocode_candidates && (
        <ul className="mt-3 space-y-1.5">
          {issue.geocode_candidates.map((c, i) => (
            <li key={i} className="flex items-center justify-between gap-3 rounded-xl bg-gray-50 px-3 py-2 text-sm">
              <span className="min-w-0 break-words">{c.label}</span>
              <button type="button" disabled={busy} onClick={() => run(() => pickCandidate(issue.id, i))}
                className="shrink-0 rounded-full border border-gray-300 bg-white px-3 py-1 text-xs hover:bg-gray-100 disabled:opacity-50">이 위치로</button>
            </li>
          ))}
        </ul>
      )}

      <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); run(() => fixAddress(issue.id, addr)); }}>
        <label className="sr-only" htmlFor={`addr-${issue.id}`}>주소 고치기</label>
        <input id={`addr-${issue.id}`} value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="올바른 주소 입력"
          className="min-w-0 flex-1 rounded-xl border border-gray-300 px-3 py-2 text-base sm:text-sm" />
        <button type="submit" disabled={busy || !addr.trim()}
          className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink-soft disabled:opacity-50">
          {busy ? "변환 중…" : "고쳐서 다시 변환"}
        </button>
      </form>
      {picking ? (
        <LocationPicker targetId={issue.id} center={center} onSaved={() => { setPicking(false); onChanged(); }} onCancel={() => setPicking(false)} />
      ) : (
        <button type="button" onClick={() => setPicking(true)} className="mt-2 text-sm text-blue-700 hover:underline">지도에서 직접 위치 지정</button>
      )}
      {msg && <p role="alert" className="mt-2 text-sm text-red-700">{msg}</p>}
    </li>
  );
}
