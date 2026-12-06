"use client";
import { useState } from "react";
import type { TargetStatus } from "@/lib/targets/status";
import { photoNames, checklistNames, sheetRows, safeName, type ExportData } from "@/lib/export/build";

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
};

// 브라우저가 파일을 저장. (미리보기처럼 다른 저장 방법이 있으면 window.__pvSave 사용)
async function saveFile(name: string, data: Uint8Array) {
  const custom = (window as unknown as { __pvSave?: (n: string, d: Uint8Array) => Promise<void> }).__pvSave;
  if (custom) return custom(name, data);
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// 결과 다운로드 카드(대시보드 진행률 아래): 결과 엑셀 + 사진 폴더를 zip 하나로
export function ExportCard({ counts }: { counts: Record<TargetStatus, number> }) {
  const total = counts.done + counts.incomplete + counts.on_hold;
  const [withPhotos, setWithPhotos] = useState(true);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setErr(null);
    setDone(null);
    try {
      setStep("점검 결과를 불러오는 중…");
      const res = await fetch("/api/export", { cache: "no-store" }) // 항상 전체 (범위 선택은 사용자 요청으로 뺌);
      const data = (await res.json().catch(() => ({}))) as ExportData & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "결과를 불러오지 못했습니다.");
      if (!data.rows.length) throw new Error("이 범위에 해당하는 점검지가 없습니다.");

      const names = photoNames(data.rows);
      setStep("엑셀을 만드는 중…");
      const XLSX = await import("@e965/xlsx");
      const ws = XLSX.utils.aoa_to_sheet(sheetRows(data));
      const head = sheetRows({ ...data, rows: [] })[0] as string[];
      ws["!cols"] = head.map((h) => ({ wch: ["점검결과", "특이사항"].includes(h) ? 40 : Math.min(30, Math.max(10, h.length * 2 + 2)) }));
      ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: data.rows.length, c: head.length - 1 } }) };
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "점검결과");
      const xlsx = new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer);

      const base = safeName(`${data.roundName}_점검결과`);
      const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = { [`${base}.xlsx`]: xlsx };
      const failed: string[] = [];
      let photoCount = 0;
      if (withPhotos) {
        const list = data.rows.flatMap((r, i) => r.photos.map((id, j) => ({ id, name: names[i][j] })));
        let got = 0;
        // 4장씩 나눠 받음
        for (let k = 0; k < list.length; k += 4) {
          setStep(`사진 ${got} / ${list.length}장 받는 중…`);
          await Promise.all(
            list.slice(k, k + 4).map(async (p) => {
              const r = await fetch(`/api/photos/${p.id}`).catch(() => null);
              if (!r || !r.ok) return failed.push(p.name);
              files[`사진/${p.name}`] = [new Uint8Array(await r.arrayBuffer()), { level: 0 }]; // jpg 는 이미 압축돼 있어 그대로 담음
              got++;
            }),
          );
        }
        photoCount = got;
      }
      if (data.template) {
        setStep("점검표 양식을 받는 중…");
        const [source, { prepareChecklist }] = await Promise.all([
          fetch(`/api/checklist?version=${encodeURIComponent(data.template.version)}`, { cache: "no-store" }),
          import("@/lib/checklist/hwpx"),
        ]);
        if (!source.ok) {
          const error = await source.json().catch(() => ({}));
          throw new Error(error.error ?? "점검표 양식을 받지 못했어요. 다시 시도해 주세요.");
        }
        const fill = prepareChecklist(new Uint8Array(await source.arrayBuffer()), data.template.spec);
        const hwpxNames = checklistNames(data.rows);
        for (const [i, row] of data.rows.entries()) {
          if (i % 8 === 0) {
            setStep(`점검표 ${i} / ${data.rows.length}개 만드는 중…`);
            await new Promise<void>((resolve) => setTimeout(resolve, 0));
          }
          const values = Object.fromEntries(Object.entries(row.raw).flatMap(([key, value]) =>
            typeof value === "string" || typeof value === "number" ? [[key, String(value)]] : []));
          files[`점검표/${hwpxNames[i]}`] = [fill({ name: row.name ?? "", date: row.inspectedAt ? new Date(row.inspectedAt) : null, values, answers: row.checklist ?? {} }), { level: 0 }];
        }
      }
      setStep("zip 파일로 묶는 중…");
      const { zipSync } = await import("fflate");
      const zip = zipSync(files);
      const fileName = `${base}_${today()}.zip`;
      await saveFile(fileName, zip);
      setDone(`${fileName} · 점검지 ${data.rows.length}곳${withPhotos ? ` · 사진 ${photoCount}장` : ""}${data.template ? ` · 점검표 ${data.rows.length}개` : ""}`);
      if (failed.length) setErr(`사진 ${failed.length}장은 받지 못해 빠졌습니다: ${failed.slice(0, 5).join(", ")}${failed.length > 5 ? " …" : ""}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setStep("");
    }
  }

  return (
    <section id="download" aria-label="결과 다운로드" className="scroll-mt-20 space-y-4 rounded-2xl border border-gray-200/70 bg-white p-5 shadow-card md:p-6">
      <div>
        <h2 className="text-lg font-extrabold tracking-tight text-ink">결과 다운로드</h2>
        <p className="mt-0.5 text-sm text-gray-500">전체 점검지 {total.toLocaleString()}곳의 결과 엑셀과 사진을 zip 파일 하나로 받습니다.</p>
      </div>
      {/* 다운로드 버튼 오른쪽에 '사진 포함' (모바일은 줄 오른쪽 끝, PC는 버튼 옆 적당한 간격) */}
      <div className="flex items-center justify-between gap-3 sm:justify-start sm:gap-6">
        <button type="button" onClick={run} disabled={busy || total === 0}
          className="flex flex-1 items-center justify-center gap-2 rounded-full bg-ink py-3 text-base font-semibold text-white hover:bg-ink-soft disabled:opacity-50 sm:flex-none sm:px-8">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19h14" /></svg>
          {busy ? "만드는 중…" : "zip 다운로드"}
        </button>
        <label className="flex shrink-0 items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-blue-600" checked={withPhotos} onChange={(e) => setWithPhotos(e.target.checked)} disabled={busy} />
          사진 포함
        </label>
      </div>
      {total === 0 && !busy && <p className="text-sm text-gray-500">이 회차에 등록된 점검지가 없습니다.</p>}
      {step && <p role="status" className="text-sm text-gray-600">{step}</p>}
      {done && <p role="status" className="rounded-xl bg-green-50 px-3 py-2 text-sm text-green-800">받았습니다: {done}</p>}
      {err && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
    </section>
  );
}
