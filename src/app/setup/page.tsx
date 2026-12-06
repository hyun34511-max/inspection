export const dynamic = "force-dynamic";
import { redirect } from "next/navigation";
import { isDbConfigured } from "@/lib/server-env";

// 서버에 Supabase 환경변수가 없을 때 보여 주는 설정 안내 화면
export default function SetupPage() {
  if (isDbConfigured()) redirect("/");
  return (
    <main className="mx-auto max-w-2xl p-6">
      <h1 className="text-2xl font-extrabold tracking-tight text-ink md:text-3xl">초기 설정이 필요합니다</h1>
      <p className="mt-3 text-sm text-gray-600">
        서버에 Supabase 연결 정보가 없습니다. 프로젝트 폴더의 <code>.env.example</code> 을{" "}
        <code>.env.local</code> 로 복사하고 값을 채운 뒤 서버를 다시 시작하세요.
      </p>
      <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm">
        <li>supabase.com 에서 새 프로젝트를 만듭니다.</li>
        <li>SQL Editor 에서 <code>supabase/migrations/0001_init.sql</code> 을 실행합니다.</li>
        <li>Settings &gt; API 의 Project URL 과 service_role 키를 <code>.env.local</code> 에 넣습니다.</li>
      </ol>
      <p className="mt-4 text-sm text-gray-600">자세한 절차는 README.md 에 있습니다.</p>
    </main>
  );
}
