"use client";
import { useEffect, useRef } from "react";

// PC에서 '사진 찍기'를 누르면 뜨는 안내 창. 확인 버튼·바깥 빈 곳·Esc 로 닫힘
export function MobileOnlyDialog({ onClose }: { onClose: () => void }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeRef.current(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="mobile-only-title" className="fixed inset-0 z-[60] flex items-center justify-center bg-ink/50 p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl">
        <span aria-hidden="true" className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-blue-50 text-blue-600">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M11 18.5h2" /></svg>
        </span>
        <h2 id="mobile-only-title" className="mt-4 text-lg font-extrabold tracking-tight text-ink">사진 찍기는 모바일에서 이용해 주세요</h2>
        <p className="mt-2 text-sm text-gray-500">PC에서는 사진을 찍을 수 없습니다. 휴대폰으로 접속해 사진을 찍거나, PC에서는 ‘앨범에서 선택’으로 사진 파일을 올려 주세요.</p>
        <button ref={okRef} type="button" onClick={onClose}
          className="mt-5 w-full rounded-full bg-ink py-2.5 text-sm font-semibold text-white hover:bg-ink-soft">확인</button>
      </div>
    </div>
  );
}
