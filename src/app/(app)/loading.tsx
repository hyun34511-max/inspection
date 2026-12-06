export default function LoadingPage() {
  return (
    <div role="status" className="space-y-4" aria-label="화면 로딩">
      <p className="text-sm font-medium text-gray-600">화면을 불러오는 중…</p>
      <div aria-hidden="true" className="space-y-4">
        <div className="h-8 w-44 max-w-full rounded-lg bg-gray-200" />
        <div className="h-5 w-64 max-w-full rounded bg-gray-200/70" />
        <div className="min-h-56 rounded-2xl border border-gray-200 bg-white/70" />
      </div>
    </div>
  );
}
