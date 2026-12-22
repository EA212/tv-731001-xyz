import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

/**
 * 缓存层三道闸的 lint 部分：写了就报错，不必等到构建。
 * 审计脚本（scripts/cache-audit.mjs）负责拦 lint 覆盖不到的写法。
 */
const cacheGuards = [
  {
    // 全站只有一个地方可以发请求；bypass 也走那里。
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/cache/http.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "fetch", message: "网络请求必须走 src/lib/cache/http.ts（全站唯一出口）" }
      ]
    }
  },
  {
    // 视图与 hook 不许直接调唯一出口：直通只给数据层用。
    files: [
      "src/app/**/*.{ts,tsx}",
      "src/components/**/*.{ts,tsx}",
      "src/lib/use-*.ts",
      "src/lib/*/use-*.ts"
    ],
    ignores: ["src/lib/cache/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/cache/http", "@/lib/cache/http"],
              message: "视图与 hook 不得直接调用唯一出口，请用 useResource 或数据层函数"
            }
          ]
        }
      ]
    }
  },
  {
    // 模块级 Map 就是「自建缓存」：只允许缓存内核与两处查表（api.ts 脚本去重、poster.ts 静态索引）。
    files: ["src/lib/**/*.{ts,tsx}"],
    ignores: ["src/lib/cache/**", "src/lib/api.ts", "src/lib/poster.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            ":matches(Program > VariableDeclaration > VariableDeclarator > NewExpression[callee.name='Map'], ExportNamedDeclaration > VariableDeclaration > VariableDeclarator > NewExpression[callee.name='Map'])",
          message:
            "模块级 Map 只能出现在缓存内核；业务侧自建缓存一律改走 src/lib/cache/registry.ts"
        }
      ]
    }
  }
];

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  ...cacheGuards
];

export default eslintConfig;
