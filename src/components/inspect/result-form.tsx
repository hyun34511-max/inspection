"use client";
import { useEffect, useRef, useState } from "react";
import { STATUS_META, STATUS_ORDER, type TargetStatus } from "@/lib/targets/status";
import { MAX_PHOTOS, MAX_TEXT } from "@/lib/results/rules";
import type { InspectTarget } from "./inspect-view";
import { MobileOnlyDialog } from "./mobile-only-dialog";
import { ChecklistFields } from "./checklist-fields";
import { compatibleAnswers, stampAnswers, type ChecklistAnswers, type ChecklistTemplate } from "@/lib/checklist/hwpx";
import { photoBlob, saveResult } from "@/lib/local/store";

type NewPhoto = { file: File; url: string; w: number; h: number };
const inspectedAtFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
const fmt = (iso: string) => inspectedAtFormat.format(new Date(iso));

const isHeic = (f: File) => /^image\/hei[cf]/i.test(f.type) || /\.(heic|heif)$/i.test(f.name);
const isImage = (f: File) => f.type.startsWith("image/") || isHeic(f);

// 아이폰 HEIC 사진: 브라우저가 직접 못 읽으면(크롬·엣지 등) JPG로 바꿈. 변환 도구(heic2any)는 필요할 때만 불러옴
async function toReadable(f: File): Promise<File> {
  if (!isHeic(f)) return f;
  const native = await createImageBitmap(f).then((b) => (b.close(), true)).catch(() => false);
  if (native) return f; // 사파리 등은 그대로 읽음
  const { default: heic2any } = await import("heic2any");
  const out = await heic2any({ blob: f, toType: "image/jpeg", quality: 0.9 });
  return new File([Array.isArray(out) ? out[0] : out], f.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
}

// 사진은 올리기 전에 브라우저에서 줄입니다 (약 300KB, 긴 변 1600px) → 저장 공간 절약
// useWebWorker 를 끄는 이유: 켜면 라이브러리가 외부 CDN 에서 스크립트를 받아 오므로, 외부 요청 없이 이 화면 안에서만 처리
async function compress(src: File): Promise<NewPhoto> {
  const f = await toReadable(src);
  const { default: imageCompression } = await import("browser-image-compression");
  const out = await imageCompression(f, { maxSizeMB: 0.3, maxWidthOrHeight: 1600, useWebWorker: false, fileType: "image/jpeg", initialQuality: 0.8 });
  const file = new File([out], (f.name.replace(/\.[^.]+$/, "") || "photo") + ".jpg", { type: "image/jpeg" });
  const bmp = await createImageBitmap(file).catch(() => null);
  return { file, url: URL.createObjectURL(file), w: bmp?.width ?? 0, h: bmp?.height ?? 0 };
}

export function ResultForm({ target, locked, template, savedTemplate, backLabel, onBack, onSaved }: { target: InspectTarget; locked: boolean; template: ChecklistTemplate | null; savedTemplate: ChecklistTemplate | null; backLabel: string; onBack: () => void; onSaved: (at: string) => void }) {
  const r = target.result;
  const [status, setStatus] = useState<TargetStatus>(target.status);
  const [resultText, setResultText] = useState(r?.resultText ?? "");
  const [draft, setDraft] = useState<{ template: ChecklistTemplate | null; answers: ChecklistAnswers }>(() => ({
    template: savedTemplate, answers: r?.checklist ?? {},
  }));
  if (draft.template?.version !== template?.version) {
    const answers = template && draft.template ? compatibleAnswers(template.spec, stampAnswers(draft.template.spec, draft.answers)) : {};
    setDraft({ template, answers });
  }
  const [removed, setRemoved] = useState<Set<string>>(() => new Set());
  const [added, setAdded] = useState<NewPhoto[]>([]);
  const [busy, setBusy] = useState<"" | "photo" | "save">("");
  const [err, setErr] = useState<string | null>(null);

  const [camOpen, setCamOpen] = useState(false);
  const nativeCam = useRef<HTMLInputElement>(null);
  // 휴대폰·태블릿(터치 화면)은 기기 카메라 앱을 열고, PC는 모바일에서 이용하라는 안내 창을 띄웁니다
  function takePhoto() {
    setErr(null);
    if (window.matchMedia("(pointer: coarse)").matches) nativeCam.current?.click();
    else setCamOpen(true);
  }
  // 화면을 떠날 때 미리보기용 사진 주소 정리
  const urls = useRef<string[]>([]);
  useEffect(() => {
    urls.current = added.map((p) => p.url);
  }, [added]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const existing = (r?.photos ?? []).filter((id) => !removed.has(id));
  const total = existing.length + added.length;

  async function addPhotos(list: FileList | File[] | null) {
    if (!list?.length) return;
    setErr(null);
    const room = MAX_PHOTOS - total;
    const all = [...list];
    const files = all.filter(isImage);
    const msgs: string[] = [];
    const skipped = all.filter((f) => !isImage(f)).map((f) => f.name);
    if (skipped.length) msgs.push(`사진 파일이 아니라서 뺐습니다: ${skipped.join(", ")}`);
    if (files.length > room) msgs.push(`사진은 점검지당 ${MAX_PHOTOS}장까지입니다. ${room}장만 추가합니다.`);
    setBusy("photo");
    const out: NewPhoto[] = [];
    const failed: string[] = [];
    // 한 장이 실패해도 나머지는 계속 처리
    for (const f of files.slice(0, Math.max(0, room))) {
      try {
        out.push(await compress(f));
      } catch {
        failed.push(f.name);
      }
    }
    if (failed.length)
      msgs.push(`이 사진은 열 수 없어 넣지 못했습니다: ${failed.join(", ")}. 파일이 손상되었거나 지원하지 않는 형식일 수 있습니다. JPG·PNG·HEIC(아이폰) 사진을 올려 주세요.`);
    setAdded((a) => [...a, ...out]);
    setErr(msgs.length ? msgs.join(" ") : null);
    setBusy("");
  }

  async function save() {
    setErr(null);
    setBusy("save");
    const body = await saveResult({
      targetId: target.id,
      status,
      resultText,
      ...(template ? { checklist: draft.answers, checklistVersion: template.version } : {}),
      keep: existing,
      photos: added.map((p) => ({ blob: p.file, type: p.file.type, w: p.w, h: p.h })),
    }).catch(() => null);
    setBusy("");
    if (!body || "error" in body) return setErr(!body ? "저장하지 못했습니다. 다시 눌러 주세요." : body.error);
    onSaved(fmt(body.inspectedAt));
  }

  const ro = locked || busy === "save";
  return (
    <div className="space-y-4 p-4">
      <div className="flex items-start gap-2">
        {/* 지도에서 왔으면 PC·휴대폰 모두 지도로 돌아가는 버튼, 아니면 휴대폰에서만 목록 버튼 */}
        <button type="button" onClick={onBack} className={`-ml-1 shrink-0 rounded-xl px-2 py-1 text-sm text-blue-700 hover:bg-blue-50 ${backLabel === "← 목록" ? "md:hidden" : ""}`}>{backLabel}</button>
        <div className="min-w-0">
          <h2 className="break-words text-xl font-extrabold tracking-tight text-ink">{target.name || "(이름 없음)"}</h2>
          <p className="text-sm text-gray-500">{target.address || "주소 없음"}{target.rowNo ? ` · 엑셀 ${target.rowNo}행` : ""}</p>
        </div>
      </div>

      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold">점검 상태</legend>
        <div className="grid grid-cols-3 gap-2">
          {STATUS_ORDER.map((s) => {
            const on = status === s;
            return (
              <button key={s} type="button" aria-pressed={on} disabled={ro} onClick={() => setStatus(s)}
                className={`rounded-2xl border-2 py-3 text-base font-semibold ${on ? "text-white" : "bg-white text-gray-700"}`}
                style={{ borderColor: STATUS_META[s].color, background: on ? STATUS_META[s].color : undefined }}>
                {STATUS_META[s].label}
              </button>
            );
          })}
        </div>
      </fieldset>

      {template && <ChecklistFields spec={template.spec} answers={draft.answers} disabled={ro}
        onEdit={(id, answer) => setDraft((prev) => ({ ...prev, answers: { ...prev.answers, [id]: answer } }))} />}

      <label className="block">
        <span className="text-sm font-semibold">점검 결과</span>
        <textarea value={resultText} onChange={(e) => setResultText(e.target.value)} maxLength={MAX_TEXT} rows={4} disabled={ro}
          placeholder="점검 내용과 결과를 적어 주세요." className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-base md:text-sm" />
      </label>

      <div>
        <div className="flex items-baseline justify-between">
          <span className="text-sm font-semibold">현장 사진</span>
          <span className="text-xs text-gray-500">{total} / {MAX_PHOTOS}장</span>
        </div>
        <ul className="mt-1.5 grid grid-cols-3 gap-2 sm:grid-cols-5" aria-label="첨부한 사진">
          {existing.map((id, i) => (
            <li key={id} className="relative">
              <StoredPhoto id={id} alt={`저장된 사진 ${i + 1}`} />
              {!ro && <button type="button" onClick={() => setRemoved(new Set([...removed, id]))} aria-label={`저장된 사진 ${i + 1} 빼기`}
                className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 text-xs text-white">✕</button>}
            </li>
          ))}
          {added.map((p, i) => (
            <li key={p.url} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={`새 사진 ${i + 1}`} className="aspect-square w-full rounded-xl border-2 border-blue-400 object-cover" />
              <span className="absolute bottom-1 left-1 rounded bg-blue-700 px-1 text-[10px] text-white">새 사진</span>
              {!ro && <button type="button" onClick={() => setAdded(added.filter((x) => x !== p))} aria-label={`새 사진 ${i + 1} 빼기`}
                className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 text-xs text-white">✕</button>}
            </li>
          ))}
        </ul>
        {!ro && total < MAX_PHOTOS && (
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={takePhoto} className="flex-1 rounded-full border border-gray-300 py-2 text-center text-sm hover:bg-gray-50">
              사진 찍기
            </button>
            <input ref={nativeCam} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true"
              onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
            <label className="relative flex-1 cursor-pointer overflow-hidden rounded-full border border-gray-300 py-2 text-center text-sm hover:bg-gray-50">
              앨범에서 선택
              {/* 확장자(.heic)를 accept 에 넣으면 안드로이드 앨범이 비고, 1px 로 숨기면 눌리지 않습니다. */}
              <input type="file" accept="image/*,image/heic,image/heif" multiple aria-label="앨범에서 사진 선택"
                className="absolute inset-0 z-10 block w-full cursor-pointer opacity-0"
                style={{ fontSize: "100px" }}
                onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
            </label>
          </div>
        )}
        {busy === "photo" && <p className="mt-1 text-xs text-gray-500">사진을 줄이는 중…</p>}
        {camOpen && <MobileOnlyDialog onClose={() => setCamOpen(false)} />}
      </div>

      <div>
        <div>
          <span className="text-sm font-semibold">점검일자</span>
          <p className="mt-1 rounded-xl bg-gray-50 px-3 py-2 text-sm text-gray-700">{r ? fmt(r.inspectedAt) : "저장할 때 자동으로 기록됩니다"}</p>
        </div>
      </div>

      {err && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}

      {!locked && (
        <div className="sticky bottom-16 bg-white/95 pb-1 pt-2 md:bottom-0">
          <button type="button" onClick={save} disabled={busy !== ""}
            className="w-full rounded-full bg-ink py-3 text-base font-semibold text-white hover:bg-ink-soft disabled:opacity-60">
            {busy === "save" ? "저장하는 중…" : "저장"}
          </button>
        </div>
      )}
    </div>
  );
}

function StoredPhoto({ id, alt }: { id: string; alt: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let dead = false;
    let objectUrl = "";
    photoBlob(id).then((blob) => {
      if (!blob || dead) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => {});
    return () => {
      dead = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);
  if (!url) return <div className="aspect-square w-full rounded-xl bg-gray-100" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} loading="lazy" decoding="async" className="aspect-square w-full rounded-xl border border-gray-200 object-cover" />;
}
