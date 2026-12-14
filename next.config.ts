import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // 서버 액션 요청 본문 한도(자료 글이 길 수 있음)
  experimental: { serverActions: { bodySizeLimit: '1mb' } },
};

export default nextConfig;
