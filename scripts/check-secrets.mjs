// 빌드 결과 중 브라우저로 내려가는 파일(.next/static)에 서버 전용 키가 들어갔는지 검사합니다.
// 사용: npm run build && npm run check:secrets
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const STATIC_DIR = ".next/static";
if (!existsSync(STATIC_DIR)) {
  console.error("먼저 npm run build 를 실행하세요.");
  process.exit(2);
}

// .env.local 값 읽기 (dotenv 없이 간단히)
const env = { ...process.env };
for (const f of [".env.local", ".env"]) {
  if (!existsSync(f)) continue;
  for (const line of readFileSync(f, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in env)) env[m[1]] = m[2];
  }
}

const SECRET_NAMES = ["KAKAO_REST_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_URL"];
const needles = [];
for (const name of SECRET_NAMES) {
  needles.push({ label: `변수 이름 ${name}`, text: name });
  if (env[name] && env[name].length >= 8) needles.push({ label: `${name} 의 값`, text: env[name] });
}

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const problems = [];
for (const file of walk(STATIC_DIR)) {
  const body = readFileSync(file, "utf8");
  for (const n of needles) if (body.includes(n.text)) problems.push(`${file}: ${n.label}`);
}

if (problems.length) {
  console.error("브라우저용 파일에서 서버 전용 키가 발견되었습니다:\n" + problems.join("\n"));
  process.exit(1);
}
console.log(`검사 통과: 브라우저용 파일 ${walk(STATIC_DIR).length}개에 서버 전용 키 없음 (검사 항목 ${needles.length}개)`);
