// 주소 문자열 정리. 카카오 주소 검색이 잘 찾도록 군더더기를 줄입니다.

export function cleanAddress(raw: string): string {
  return raw
    .replace(/[ \t\r\n]+/g, " ")
    .replace(/\([^)]*\)/g, " ")   // (역삼동), (○○빌딩) 같은 괄호 설명
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[「」『』"']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// 주소 검색이 실패했을 때 차례로 시도할 더 짧은 형태들
// 예: "서울 강남구 테헤란로 152, 3층 301호" → "서울 강남구 테헤란로 152"
export function fallbackForms(clean: string): string[] {
  const out: string[] = [];
  const add = (s: string) => {
    const t = s.replace(/[,\s]+$/, "").trim();
    if (t && t !== clean && !out.includes(t)) out.push(t);
  };
  add(clean.split(",")[0]);
  // 건물번호(예: 152, 152-3) 또는 지번(123-4번지) 뒤를 자름
  const m = clean.match(/^(.*?(?:로|길|동|리|가)\s*\d+(?:-\d+)?)(?:번지)?\b/);
  if (m) add(m[1]);
  // 층·호 표기 제거
  add(clean.replace(/\s*(지하)?\d+\s*층.*$/, "").replace(/\s*\d+\s*호.*$/, ""));
  return out;
}
