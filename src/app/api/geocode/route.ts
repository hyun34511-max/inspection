import { NextResponse } from "next/server";
import { geocode } from "@/lib/geocode/kakao";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
const PER_CALL = 10;

type Item = { address?: unknown; alt?: unknown };

// 주소 문자열만 받아 카카오 좌표를 돌려줍니다. 저장은 브라우저가 합니다.
export async function POST(req: Request) {
  if (!rateLimit(`geocode:${clientIp(req)}`, 120, 60_000)) {
    return NextResponse.json({ error: "요청이 너무 많습니다. 잠시 후 다시 시도하세요." }, { status: 429 });
  }
  const body = (await req.json().catch(() => null)) as { items?: Item[] } | null;
  const items = body?.items;
  if (!Array.isArray(items) || items.length === 0 || items.length > PER_CALL) {
    return NextResponse.json({ error: "변환할 주소가 없습니다." }, { status: 400 });
  }
  try {
    const results = [];
    for (const item of items) {
      const address = typeof item?.address === "string" ? item.address : "";
      const alt = typeof item?.alt === "string" ? item.alt : "";
      let result = await geocode(address);
      if (result.status === "failed" && alt) {
        const second = await geocode(alt);
        if (second.status !== "failed") result = { ...second, message: `보조 주소(${alt})로 찾음` };
      }
      results.push(result);
    }
    return NextResponse.json({ results });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 502 });
  }
}
