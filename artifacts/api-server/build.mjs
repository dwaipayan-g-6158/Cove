import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import esbuildPluginPino from "esbuild-plugin-pino";
import { rm } from "node:fs/promises";

// Plugins (e.g. 'esbuild-plugin-pino') may use `require` to resolve dependencies
globalThis.require = createRequire(import.meta.url);

const artifactDir = path.dirname(fileURLToPath(import.meta.url));

async function buildAll() {
  const distDir = path.resolve(artifactDir, "dist");
  await rm(distDir, { recursive: true, force: true });

  await esbuild({
    entryPoints: [path.resolve(artifactDir, "src/index.ts")],
    platform: "node",
    bundle: true,
    format: "esm",
    outdir: distDir,
    outExtension: { ".js": ".mjs" },
    logLevel: "info",
    // Some packages may not be bundleable, so we externalize them, we can add more here as needed.
    // Some of the packages below may not be imported or installed, but we're adding them in case they are in the future.
    // Examples of unbundleable packages:
    // - uses native modules and loads them dynamically (e.g. sharp)
    // - use path traversal to read files (e.g. @google-cloud/secret-manager loads sibling .proto files)
    external: [
      "*.node",
      "sharp",
      "better-sqlite3",
      "sqlite3",
      "canvas",
      "bcrypt",
      "argon2",
      "fsevents",
      "re2",
      "farmhash",
      "xxhash-addon",
      "bufferutil",
      "utf-8-validate",
      "ssh2",
      "cpu-features",
      "dtrace-provider",
      "isolated-vm",
      "lightningcss",
      "pg-native",
      "oracledb",
      "mongodb-client-encryption",
      "nodemailer",
      "handlebars",
      "knex",
      "typeorm",
      "protobufjs",
      "onnxruntime-node",
      "@tensorflow/*",
      "@prisma/client",
      "@mikro-orm/*",
      "@grpc/*",
      "@swc/*",
      "@aws-sdk/*",
      "@azure/*",
      "@opentelemetry/*",
      "@google-cloud/*",
      "@google/*",
      "googleapis",
      "firebase-admin",
      "@parcel/watcher",
      "@sentry/profiling-node",
      "@tree-sitter/*",
      "aws-sdk",
      "classic-level",
      "dd-trace",
      "ffi-napi",
      "grpc",
      "hiredis",
      "kerberos",
      "leveldown",
      "miniflare",
      "mysql2",
      "newrelic",
      "odbc",
      "piscina",
      "realm",
      "ref-napi",
      "rocksdb",
      "sass-embedded",
      "sequelize",
      "serialport",
      "snappy",
      "tinypool",
      "usb",
      "workerd",
      "wrangler",
      "zeromq",
      "zeromq-prebuilt",
      "playwright",
      "puppeteer",
      "puppeteer-core",
      "electron",
      // Sloppy-mode CJS (implicit globals in its apminsight module): crashes when bundled into strict ESM.
      "zcatalyst-sdk-node",
    ],
    sourcemap: "linked",
    plugins: [
      // pino relies on workers to handle logging, instead of externalizing it we use a plugin to handle it
      esbuildPluginPino({ transports: ["pino-pretty"] })
    ],
    // Make sure packages that are cjs only (e.g. express) but are bundled continue to work in our esm output file
    banner: {
      js: `import { createRequire as __bannerCrReq } from 'node:module';
import __bannerPath from 'node:path';
import __bannerUrl from 'node:url';

globalThis.require = __bannerCrReq(import.meta.url);
globalThis.__filename = __bannerUrl.fileURLToPath(import.meta.url);
globalThis.__dirname = __bannerPath.dirname(globalThis.__filename);
    `,
    },
  });
}

async function copyWeb() {
  // Bundle the built web app (artifacts/cove/dist/public) into dist/public for single-origin AppSail hosting.
  const { cp, access } = await import("node:fs/promises");
  const webDist = path.resolve(artifactDir, "../cove/dist/public");
  try { await access(path.join(webDist, "index.html")); } catch { console.warn("web build not found, skipping:", webDist); return; }
  await cp(webDist, path.resolve(artifactDir, "dist/public"), { recursive: true });
}

async function installRuntimeDeps() {
  // dist/ is the AppSail build path, so externals must be installed inside it.
  const { writeFile } = await import("node:fs/promises");
  const { execSync } = await import("node:child_process");
  const distDir = path.resolve(artifactDir, "dist");
  const sdkVersion = JSON.parse(
    await (await import("node:fs/promises")).readFile(path.resolve(artifactDir, "../../lib/datastore/package.json"), "utf8"),
  ).dependencies["zcatalyst-sdk-node"];
  // puppeteer-core is external too (page capture via a remote browser), so it must ship in dist.
  const puppeteerVersion = JSON.parse(
    await (await import("node:fs/promises")).readFile(path.resolve(artifactDir, "package.json"), "utf8"),
  ).dependencies["puppeteer-core"];
  await writeFile(
    path.join(distDir, "package.json"),
    JSON.stringify({ name: "cove-appsail", private: true, type: "module", dependencies: { "zcatalyst-sdk-node": sdkVersion, "puppeteer-core": puppeteerVersion } }, null, 2),
  );
  execSync("npm install --omit=dev --no-audit --no-fund --loglevel=error", { cwd: distDir, stdio: "inherit" });
}

async function fixPinoWorkerPaths() {
  // esbuild-plugin-pino hardcodes the build machine's absolute dist path (e.g. C:\...\dist), which breaks on AppSail.
  // Point it at the bundle's runtime directory instead (globalThis.__dirname is set by the banner above).
  const { readFile, writeFile } = await import("node:fs/promises");
  const distDir = path.resolve(artifactDir, "dist");
  const file = path.join(distDir, "index.mjs");
  const src = await readFile(file, "utf8");
  const literal = `const outputDir = ${JSON.stringify(distDir)};`;
  if (!src.includes(literal)) throw new Error("pino outputDir literal not found; build.mjs path fix needs updating");
  await writeFile(file, src.split(literal).join("const outputDir = globalThis.__dirname;"));
}

buildAll().then(fixPinoWorkerPaths).then(copyWeb).then(installRuntimeDeps).catch((err) => {
  console.error(err);
  process.exit(1);
});
