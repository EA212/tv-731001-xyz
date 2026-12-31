import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 不生成浏览器 source map，避免源码原文（含份额与还原逻辑）被直接反查。
  // 构建后的明文密钥残留由 scripts/verify-key-absence.js 另行校验。
  productionBrowserSourceMaps: false,
  // 机佬演员数据包：.br 是预压缩的静态文件，必须带 Content-Encoding: br 直出（与 edgeone.json 同一规则），
  // 浏览器原生解压，不依赖 JS 解压库（兼容 iOS 15.5 / 旧安卓 WebView）。
  async headers() {
    return [
      {
        source: "/actors/v1/:file*.br",
        headers: [
          { key: "Content-Encoding", value: "br" },
          { key: "Vary", value: "Accept-Encoding" },
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" }
        ]
      },
      {
        source: "/actors/v1/:file*.json",
        headers: [{ key: "Cache-Control", value: "no-cache" }]
      }
    ];
  }
};

export default nextConfig;
