"use client";
import { createContext, lazy, Suspense, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { WizardStart } from "./upload-wizard";

const UploadWizard = lazy(() => import("./upload-wizard").then((module) => ({ default: module.UploadWizard })));

const BeginUploadContext = createContext<{ begin: (file: File) => void; openMode: (mode: "issues" | "resume") => void } | null>(null);

// 준비 화면·자료 칸의 엑셀 버튼이 고른 파일을 업로드 창으로 넘깁니다.
export function useBeginUpload() {
  return useContext(BeginUploadContext)?.begin ?? null;
}

// ?upload=issues / ?upload=resume 은 이 조각만 Suspense 안에 둡니다.
export function UploadQuery() {
  const params = useSearchParams();
  const openMode = useContext(BeginUploadContext)?.openMode;
  const mode = params.get("upload");
  const openRef = useRef(openMode);
  openRef.current = openMode;
  useEffect(() => {
    if (mode === "issues" || mode === "resume") openRef.current?.(mode);
  }, [mode]);
  return null;
}

// 업로드 창은 화면 전체에 하나만 둡니다.
// 대시보드의 '주소 오류 확인'·'변환 이어서 하기' 는 ?upload=issues / ?upload=resume 으로 이 창을 엽니다.
export function UploadHost({ roundId, roundName, locked, pending, children }: { roundId: string | null; roundName: string | null; locked: boolean; pending: number; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [start, setStart] = useState<WizardStart | null>(null);
  const [seq, setSeq] = useState(0);
  const downOnBackdrop = useRef(false);

  function close() {
    setStart(null);
    if (new URLSearchParams(window.location.search).has("upload")) router.replace(pathname);
    router.refresh();
  }

  const api = useMemo(() => ({
    begin(file: File) {
      if (!roundId || locked) return;
      setSeq((n) => n + 1);
      setStart({ kind: "file", file });
    },
    openMode(mode: "issues" | "resume") {
      if (!roundId) return;
      setStart(mode === "issues" ? { kind: "issues" } : { kind: "resume", pending });
    },
  }), [roundId, locked, pending]);

  useEffect(() => {
    if (!start) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);

  return (
    <BeginUploadContext.Provider value={api}>
      {children}
      {start && roundId && (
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
    </BeginUploadContext.Provider>
  );
}
