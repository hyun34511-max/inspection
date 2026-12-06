// 화면 이동이 느릴 때 본문 한가운데와 맨 위에 로딩을 보여 줍니다.
export function RouteLoading({ cover = false }: { cover?: boolean }) {
  const mark = (
    <div role="status" aria-live="polite" className="flex flex-col items-center gap-3">
      <span aria-hidden="true" className="size-9 animate-spin rounded-full border-[3px] border-gray-200 border-t-blue-700 motion-reduce:animate-none" />
      <p className="text-sm font-semibold text-gray-600">불러오는 중…</p>
    </div>
  );
  const bar = (
    <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-50 h-1 overflow-hidden bg-blue-100">
      <div className="h-full w-1/3 animate-route-bar bg-blue-700" />
    </div>
  );
  if (cover) {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#f3f6fc]/80">
        {bar}
        {mark}
      </div>
    );
  }
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      {bar}
      {mark}
    </div>
  );
}
