"use client";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { deleteRound, selectRound } from "@/lib/local/store";
import { CreateRoundForm } from "@/components/rounds/create-round-form";
import { RouteLoading } from "@/components/route-loading";

export type RoundItem = { id: string; name: string; count: number; locked: boolean };

// 상단 회차 선택. 누르면 회차 목록이 펼쳐지고, 목록 맨 아래 + 를 누르면 회차 관리(새 회차 만들기)가 열립니다.
export function RoundSelect({ rounds, currentId, autoManage = false }: { rounds: RoundItem[]; currentId: string | null; autoManage?: boolean }) {
  const [mode, setMode] = useState<"closed" | "list" | "manage">(autoManage ? "manage" : "closed");
  const [pending, start] = useTransition();
  const boxRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelDeleteRef = useRef<HTMLButtonElement>(null);
  const [deleting, setDeleting] = useState<RoundItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deletePending, startDelete] = useTransition();
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const current = rounds.find((r) => r.id === currentId) ?? null;

  // 창은 회차 버튼 바로 아래에 열림 (화면 오른쪽 끝을 넘지 않게 왼쪽 위치만 조정)
  useLayoutEffect(() => {
    if (mode === "closed") return;
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      const vw = document.documentElement.clientWidth;
      const width = Math.min(288, vw - 16);
      setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, vw - width - 8)), width });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [mode]);

  // 바깥을 누르거나 Esc 를 누르면 닫힘
  useEffect(() => {
    if (mode === "closed") return;
    const onDown = (e: PointerEvent) => { if (!dialogRef.current?.open && !boxRef.current?.contains(e.target as Node)) setMode("closed"); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !dialogRef.current?.open) setMode("closed"); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [mode]);

  function choose(id: string) {
    setMode("closed");
    if (id !== currentId) start(() => selectRound(id));
  }

  useEffect(() => {
    if (!deleting) return;
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
    cancelDeleteRef.current?.focus();
  }, [deleting]);

  function confirmDelete() {
    if (!deleting || deletePending) return;
    setDeleteError(null);
    startDelete(async () => {
      try {
        const result = await deleteRound(deleting.id);
        if ("error" in result) return setDeleteError(result.error);
        dialogRef.current?.close();
        setDeleting(null);
        setMode(rounds.length === 1 ? "manage" : "list");
        setNotice(result.warning ?? null);
        btnRef.current?.focus();
      } catch {
        setDeleteError("삭제 결과를 확인하지 못했어요. 회차 목록을 새로 열어 확인해 주세요.");
      }
    });
  }

  return (
    <div ref={boxRef} className="relative">
      {(pending || deletePending) && <RouteLoading cover />}
      <button ref={btnRef} type="button" aria-label="점검 회차" aria-expanded={mode !== "closed"}
        onClick={() => setMode((m) => (m === "closed" ? "list" : "closed"))} disabled={pending}
        className="flex max-w-[55vw] items-center gap-2 rounded-full border border-gray-300 bg-white px-3.5 py-1.5 text-sm font-semibold hover:bg-gray-50 disabled:opacity-60">
        <span className={`truncate ${current ? "" : "text-gray-500"}`}>{current?.name ?? "회차 없음"}</span>
        <span aria-hidden="true" className="text-xs text-gray-500">▾</span>
      </button>

      {mode !== "closed" && (
        <div className="fixed z-50 rounded-2xl border border-gray-200/70 bg-white shadow-lg" data-pop="round"
          style={pos ? { top: pos.top, left: pos.left, width: pos.width } : { visibility: "hidden" }}>
          {mode === "list" ? (
            <>
              {rounds.length > 0 ? (
                <ul aria-label="점검 회차 목록" className="max-h-60 overflow-y-auto py-1">
                  {rounds.map((r) => (
                    <li key={r.id} className={`flex items-center gap-1 pr-1.5 ${r.id === currentId ? "bg-blue-50" : ""}`}>
                      <button type="button" onClick={() => choose(r.id)} aria-current={r.id === currentId ? "true" : undefined}
                        className={`flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-gray-50 ${r.id === currentId ? "font-semibold text-blue-900" : ""}`}>
                        <span className="min-w-0 break-words">{r.name}</span>
                          <span className="shrink-0 text-xs font-normal tabular-nums text-gray-500">{r.count.toLocaleString()}곳</span>
                      </button>
                      <button type="button" aria-label={r.locked ? `${r.name} 회차 삭제 불가 (잠금)` : `${r.name} 회차 삭제`}
                        title={r.locked ? "잠긴 회차는 삭제할 수 없어요" : "회차 삭제"} disabled={r.locked}
                        onClick={() => { setDeleteError(null); setNotice(null); setDeleting(r); }}
                        className="grid size-11 shrink-0 place-items-center rounded-xl text-gray-600 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-red-700 disabled:opacity-40">
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="size-4">
                          <path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5" />
                        </svg>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-3 py-3 text-sm text-gray-500">아직 만든 회차가 없습니다.</p>
              )}
              <button type="button" aria-label="회차 관리" onClick={() => setMode("manage")}
                className="flex w-full items-center justify-center gap-1 border-t border-gray-100 py-1.5 text-base text-blue-700 hover:bg-blue-50">
                <span aria-hidden="true">+</span>
              </button>
            </>
          ) : (
            <div id="round-manager" role="dialog" aria-label="회차 관리" className="p-3">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold">회차 관리</h2>
                {rounds.length > 0 && (
                  <button type="button" onClick={() => setMode("list")} className="rounded-xl px-2 py-1 text-xs text-gray-600 hover:bg-gray-100">목록으로</button>
                )}
              </div>
              <CreateRoundForm onCreated={() => setMode("closed")} />
            </div>
          )}
          {notice && <p role="status" className="border-t border-gray-100 px-3 py-2 text-xs text-gray-700">{notice}</p>}
        </div>
      )}
      {deleting && (
        <dialog ref={dialogRef} aria-labelledby="round-delete-title"
          onCancel={(event) => { if (deletePending) event.preventDefault(); }} onClose={() => setDeleting(null)}
          className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-sm overscroll-contain rounded-2xl border border-gray-200 bg-white p-5 text-ink shadow-xl backdrop:bg-slate-950/45">
          <h2 id="round-delete-title" className="text-lg font-bold">점검 회차를 삭제할까요?</h2>
          <div className="mt-4 space-y-3">
            {deleteError && <p role="alert" className="text-sm text-red-700">{deleteError}</p>}
            <div className="flex justify-end gap-2">
              <button ref={cancelDeleteRef} type="button" onClick={() => dialogRef.current?.close()} disabled={deletePending}
                className="min-h-11 rounded-xl border border-gray-300 px-4 text-sm font-semibold hover:bg-gray-50 disabled:opacity-50">취소</button>
              <button type="button" onClick={confirmDelete} disabled={deletePending} className="min-h-11 rounded-xl bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60">
                {deletePending ? "삭제하는 중…" : "확인"}
              </button>
            </div>
          </div>
        </dialog>
      )}
    </div>
  );
}
