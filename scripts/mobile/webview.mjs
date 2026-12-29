import { build, context } from "esbuild";
import { compile, optimize } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { checkReaderApp } from "./bundle-checks.mjs";

// 웹 배포와 함께 생성한다. Next 라우터, 웹 세션·결제와 서버 모듈은 앱 문서에 싣지 않는다.
const theme = resolve("src/app/globals.css");
// 작품 이름과 대표 대사에 쓰는 명조(웹의 homeSerif와 같은 글꼴). 화면에 쓰인 글자가 든 조각만 내려받는다.
const serif = resolve("node_modules/@fontsource-variable/hahmlet");
const options = {
  entryPoints: ["src/components/mobile/webview.ts"],
  platform: "browser", target: ["safari16", "chrome110"], bundle: true, format: "iife",
  minify: true, charset: "utf8", write: false, metafile: true, legalComments: "none",
  define: { "process.env.ENABLE_MOCK_PAYMENTS": '"false"', "process.env.NODE_ENV": '"production"' },
  banner: { js: "var __webpack_nonce__=document.currentScript.nonce;" },
  plugins: [{
    name: "app-surface",
    setup(ctx) {
      ctx.onResolve({filter: /^sonner$/}, () => ({ path: resolve("src/components/mobile/notifications.tsx") }));
      ctx.onResolve({filter: /^(?:next(?:\/|$)|server-only|@\/db(?:\/|$)|node:|drizzle-orm)/}, ({path}) => {
        throw Error("앱 화면에 사용할 수 없는 모듈 " + path);
      });
      ctx.onLoad({filter: /\/mobile\/webview\.ts$/}, () => ({watchFiles:[theme]}));
      ctx.onEnd(async ({ errors, outputFiles, metafile }) => {
        if (errors.length) return;
        const js = Buffer.from(outputFiles[0].contents);
        checkReaderApp(js, "WebView");
        if (/\bprocess\.env\b|\bDATABASE_URL\b|_SECRET\b|_API_KEY\b|https?:\/\/(?:www\.)?areun\.ai\b|\/api\/(?!mobile\/v1)|["'` ]\/(?:store|admin|payment|checkout|billing)(?:[/?'"`]|$)/.test(js.toString())) {
          throw Error("앱 웹뷰에 웹 전용 주소 또는 서버 설정이 포함됐습니다.");
        }

        // 웹과 같은 토큰·기본 스타일을 쓰되 이 화면이 실제로 의존하는 파일만 스캔한다.
        const files = Object.keys(metafile.inputs).filter(file => file.startsWith("src/"));
        const classes = new Scanner({}).scanFiles(await Promise.all(files.map(async file => ({
          content: await readFile(file, "utf8"), extension: extname(file).slice(1),
        }))));
        const styles = await compile(await readFile(theme, "utf8"), {base: dirname(theme), onDependency() {}});
        const faces = (await readFile(resolve(serif, "index.css"), "utf8")).replaceAll("./files/", "/m/fonts/");
        const css = optimize(faces + styles.build(classes), {minify:true}).code;
        if (!css.includes(".bg-primary") || !css.includes(".text-muted-foreground")) throw Error("앱 스타일 생성 실패");
        if (!process.argv.includes("--check")) {
          await rm("public/m/fonts", {recursive:true, force:true});
          await Promise.all([
            cp(resolve(serif, "files"), "public/m/fonts", {recursive:true, dereference:true}),
            writeFile("public/m/shared.js", js), writeFile("public/m/shared.css", css),
          ]);
        }
        console.log("[webview]", files.length, "modules", js.length, "JS", css.length, "CSS");
      });
    },
  }],
};
if (process.argv.includes("--watch")) {
  const watcher = await context(options);
  await watcher.watch();
} else await build(options);
