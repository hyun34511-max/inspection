"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createRound } from "@/lib/local/store";

// 회차 이름만 입력해서 만듭니다 (시작일·종료일 입력 없음, 사용자 요청)
export function CreateRoundForm({ onCreated }: { onCreated?: () => void } = {}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneAt, setDoneAt] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!doneAt) return;
    formRef.current?.reset();
    onCreated?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doneAt]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "");
    setPending(true);
    setError(null);
    const result = await createRound(name);
    setPending(false);
    if ("error" in result) return setError(result.error);
    setDoneAt(result.at);
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-2">
      <label className="block">
        <span className="text-sm font-medium">새 회차 이름</span>
        <div className="mt-1 flex gap-2">
          <input name="name" required maxLength={100} placeholder="예: 2027 상반기 점검"
            className="min-w-0 flex-1 rounded-xl border border-gray-300 px-2.5 py-1.5 text-base md:text-sm" />
          <button type="submit" disabled={pending}
            className="shrink-0 rounded-full bg-ink px-2.5 py-1.5 text-sm font-semibold text-white hover:bg-ink-soft disabled:opacity-60">
            {pending ? "만드는 중…" : "회차 만들기"}
          </button>
        </div>
      </label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {doneAt > 0 && <p role="status" className="text-sm text-green-700">회차를 만들고 선택했습니다.</p>}
    </form>
  );
}
