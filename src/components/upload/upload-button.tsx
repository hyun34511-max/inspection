"use client";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { WizardStart } from "./upload-wizard";

const UploadWizard = lazy(() => import("./upload-wizard").then((module) => ({ default: module.UploadWizard })));

// 상단 회차 선택 오른쪽의 '엑셀 업로드' 버튼.
// 파일을 고르면 같은 창에서 읽은 내용 확인 → 등록·좌표 변환 → 주소 오류 수정까지 이어집니다.
// 대시보드의 '주소 오류 확인'·'변환 이어서 하기' 는 ?upload=issues / ?upload=resume 으로 이 창을 엽니다.
export function UploadButton({ roundId, roundName, locked, pending }: { roundId: string | null; roundName: string | null; locked: boolean; pending: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const inputRef = useRef<HTMLInputElement>(null);
  const [start, setStart] = useState<WizardStart | null>(null);
  const [seq, setSeq] = useState(0);
  const downOnBackdrop = useRef(false);

  const mode = params.get("upload");
  useEffect(() => {
    if (!roundId) return;
    if (mode === "issues") setStart({ kind: "issues" });
    else if (mode === "resume") setStart({ kind: "resume", pending });
  }, [mode, roundId, pending]);

  function close() {
    setStart(null);
    if (mode) router.replace(pathname);
    router.refresh();
  }

  // Esc 로도 닫힘
  useEffect(() => {
    if (!start) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);

  const disabled = !roundId || locked;
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        title={!roundId ? "회차를 먼저 만드세요" : locked ? "잠긴 회차입니다" : undefined}
        onClick={() => inputRef.current?.click()}
        className="whitespace-nowrap rounded-full bg-ink px-4 py-1.5 text-sm font-semibold text-white hover:bg-ink-soft disabled:cursor-not-allowed disabled:bg-gray-300"
      >
        엑셀 업로드
      </button>
      <a
        href="/upload-template.xlsx"
        download="엑셀 업로드 양식.xlsx"
        className="whitespace-nowrap rounded-full border border-gray-300 bg-white px-4 py-1.5 text-sm font-semibold text-ink hover:bg-gray-50"
      >
        엑셀 양식 다운로드
      </a>
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        aria-label="엑셀 파일 선택"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) {
            setSeq((n) => n + 1);
            setStart({ kind: "file", file: f });
          }
        }}
      />
      {start && roundId && (
        // 창 바깥 빈 곳을 누르면 닫힘 (창 안에서 누르기 시작해 바깥에서 뗀 경우는 제외)
        <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/40 p-2 sm:p-6" role="dialog" aria-modal="true" aria-label="엑셀 업로드"
          onPointerDown={(e) => { downOnBackdrop.current = e.target === e.currentTarget; }}
          onClick={(e) => { if (downOnBackdrop.current && e.target === e.currentTarget) close(); downOnBackdrop.current = false; }}>
          <div className="w-full max-w-5xl rounded-xl bg-gray-50 shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-200 bg-white px-4 py-3 sm:rounded-t-xl">
              <h2 className="font-bold">
                {start.kind === "issues" ? "주소 오류 확인" : "엑셀 업로드"}
                <span className="ml-2 text-sm font-normal text-gray-500">{roundName}</span>
              </h2>
              <button type="button" onClick={close} className="rounded-xl px-3 py-1 text-sm hover:bg-gray-100">닫기</button>
            </div>
            <div className="p-3 sm:p-4">
            <Suspense fallback={<p role="status" className="p-4 text-sm text-gray-600">업로드 화면을 여는 중…</p>}>
              <UploadWizard key={`${start.kind}-${seq}`} roundId={roundId} start={start} onClose={close} />
            </Suspense>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
