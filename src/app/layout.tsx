import type { Metadata } from "next";
import { STORAGE_KEYS, STORAGE_VERSION } from "../lib/storage/keys";
import "./globals.css";

export const metadata: Metadata = {
  title: "导航站",
  description: "网站导航",
};

/**
 * 主题引导脚本：在首帧之前把 data-theme 落好，避免浅色用户看到一次黑屏闪烁。
 * 只读、只写属性，不碰任何业务数据；读取失败一律保持默认深色。
 */
const THEME_BOOTSTRAP = `(function(){try{var raw=localStorage.getItem(${JSON.stringify(
  STORAGE_KEYS.preferences
)});if(!raw)return;var saved=JSON.parse(raw);if(!saved||saved.v!==${STORAGE_VERSION})return;var theme=saved.data&&saved.data.theme;if(theme==="light"||theme==="dark"){document.documentElement.dataset.theme=theme}}catch(e){}})()`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <meta name="referrer" content="no-referrer" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <link rel="icon" href="/favicon.ico" type="image/x-icon" />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body className="antialiased">
        {children}
      </body>
    </html>
  );
}
