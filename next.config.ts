import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 예전 주소로 들어와도 새 위치로 이동 (회차 관리는 대시보드, 업로드는 상단 버튼)
  async redirects() {
    return [
      { source: "/rounds", destination: "/", permanent: false },
      { source: "/upload", destination: "/", permanent: false },
      { source: "/upload/issues", destination: "/?upload=issues", permanent: false },
    ];
  },
};

export default nextConfig;
