import { CreateRoundForm } from "@/components/rounds/create-round-form";
import { ExcelPick, TemplateDownload } from "./excel-pick";

export function SetupFlow({ round }: { round: { name: string; locked: boolean } | null }) {
  const ready = Boolean(round);
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink md:text-4xl">점검 준비</h1>
        <p className="mt-2 text-sm text-gray-500 md:text-base">회차 이름을 정하고 점검지 엑셀을 올리면, 지도에서 바로 점검할 수 있습니다.</p>
      </div>
      <ol className="space-y-3">
        <li className="rounded-2xl border border-gray-200/70 bg-white p-4 shadow-card md:p-5">
          <StepHead n={1} title="점검 회차" done={ready} />
          <div className="mt-3">
            {round ? (
              <p className="text-sm text-gray-700">이 회차: <b className="text-blue-600">{round.name}</b>. 다른 회차는 상단 목록에서 고릅니다.</p>
            ) : (
              <CreateRoundForm />
            )}
          </div>
        </li>
        <li className={`rounded-2xl border border-gray-200/70 bg-white p-4 shadow-card md:p-5 ${ready ? "" : "opacity-60"}`}>
          <StepHead n={2} title="점검지 엑셀" done={false} />
          <div className="mt-3 space-y-3">
            <p className="text-sm text-gray-600">양식을 받아 점검지를 채운 뒤 그대로 올립니다. 열 이름 확인과 주소 좌표 변환이 이어서 열립니다.</p>
            <div className="flex flex-wrap items-start gap-2">
              <TemplateDownload />
              <ExcelPick label="엑셀 올리기" disabled={!ready || round?.locked} title={!ready ? "회차를 먼저 만드세요" : round?.locked ? "잠긴 회차입니다" : undefined} />
            </div>
          </div>
        </li>
        <li className="rounded-2xl border border-gray-200/70 bg-white p-4 shadow-card md:p-5">
          <StepHead n={3} title="지도에서 보기" done={false} />
          <div className="mt-3 space-y-2">
            <p className="text-sm text-gray-600">점검지가 등록되면 지도에서 위치와 방문 경로를 볼 수 있습니다.</p>
            <button type="button" disabled className="inline-flex min-h-9 cursor-not-allowed items-center rounded-full bg-gray-300 px-4 py-2 text-sm font-semibold text-white">
              지도에서 보기
            </button>
          </div>
        </li>
      </ol>
    </div>
  );
}

function StepHead({ n, title, done }: { n: number; title: string; done: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span className={`grid size-7 place-items-center rounded-full text-sm font-bold ${done ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-600"}`} aria-hidden="true">{done ? "✓" : n}</span>
      <h2 className="font-extrabold tracking-tight text-ink">{title}</h2>
      {done && <span className="text-xs font-semibold text-blue-700">완료</span>}
    </div>
  );
}
