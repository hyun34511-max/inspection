"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { IssueRow, type Issue } from "./issue-row";

// 업로드 흐름 마지막 단계: 좌표로 바꾸지 못한 주소를 바로 고치거나 후보를 고름
export function IssuesList({ roundId }: { roundId: string }) {
  const router = useRouter();
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [center, setCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/issues?roundId=${encodeURIComponent(roundId)}`, { cache: "no-store" });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return setError(body.error ?? "목록을 불러오지 못했습니다.");
    setIssues(body.issues);
    setCenter(body.center ?? null);
  }, [roundId]);

  useEffect(() => {
    load();
  }, [load]);

  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!issues) return <p className="text-sm text-gray-500">주소 오류를 불러오는 중…</p>;
  if (issues.length === 0) return <p className="rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800">확인할 주소 오류가 없습니다.</p>;

  return (
    <div className="space-y-3">
      <h3 className="font-semibold">주소 오류 {issues.length}건 · 고쳐서 다시 변환하거나 맞는 위치를 고르세요</h3>
      <ul className="space-y-3">
        {issues.map((i) => (
          <IssueRow key={i.id} issue={i} center={center} onChanged={() => { load(); router.refresh(); }} />
        ))}
      </ul>
    </div>
  );
}
