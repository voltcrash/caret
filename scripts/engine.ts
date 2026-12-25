import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, "packages/typing-engine/generated");
const cacheFile = resolve(output, "build-cache.json");
function checkPayload(): void {
  const budgets = JSON.parse(
    readFileSync(
      resolve(root, "docs/rust-engine/performance-budgets.json"),
      "utf8",
    ),
  ) as {
    wasmRawBytes: number;
    wasmGzipBytes: number;
    auditWasmRawBytes: number;
    auditWasmGzipBytes: number;
  };
  for (const [name, raw, gzip] of [
    ["engine", budgets.wasmRawBytes, budgets.wasmGzipBytes],
    ["audit", budgets.auditWasmRawBytes, budgets.auditWasmGzipBytes],
  ] as const) {
    const wasm = readFileSync(resolve(output, `${name}_bg.wasm`));
    const gzipBytes = gzipSync(wasm, { level: 6 }).byteLength;
    if (wasm.byteLength > raw || gzipBytes > gzip) {
      throw new Error(
        `Typing ${name} payload exceeds frozen budget: ${wasm.byteLength} raw / ${gzipBytes} gzip bytes`,
      );
    }
  }
}
function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const path = resolve(directory, entry.name);
      return entry.isDirectory() ? files(path) : [path];
    })
    .sort();
}
function digest(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}
function binaryenVersion(): string {
  const pkg = JSON.parse(
    readFileSync(resolve(root, "package.json"), "utf8"),
  ) as { devDependencies?: Record<string, string> };
  const version = pkg.devDependencies?.["binaryen"];
  if (version === undefined) {
    throw new Error("Unable to read pinned binaryen version from package.json");
  }
  return version;
}
function fingerprint(): string {
  const sources = [
    "Cargo.toml",
    "Cargo.lock",
    "rust-toolchain.toml",
    "scripts/engine.ts",
    "crates/typing-engine/Cargo.toml",
    "crates/typing-engine-wasm/Cargo.toml",
    "crates/typing-audit-wasm/Cargo.toml",
  ].map((path) => resolve(root, path));
  // Tests and terminal sources cannot affect Wasm/binding output. Keep native
  // iteration independent; all actual runtime data, declarations and build inputs
  // still participate in the verified output cache.
  for (const path of [
    "crates/typing-engine/src",
    "crates/typing-engine/data",
    "crates/typing-engine-wasm/src",
    "crates/typing-audit-wasm/src",
    ".cargo",
  ]) {
    const directory = resolve(root, path);
    if (existsSync(directory)) sources.push(...files(directory));
  }
  for (const crate of [
    "typing-engine",
    "typing-engine-wasm",
    "typing-audit-wasm",
  ]) {
    const buildScript = resolve(root, "crates", crate, "build.rs");
    if (existsSync(buildScript)) sources.push(buildScript);
  }
  const environment = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        key.startsWith("RUST") ||
        key.startsWith("CARGO_PROFILE_") ||
        key.startsWith("CARGO_BUILD_") ||
        key === "CARGO_ENCODED_RUSTFLAGS",
    ),
  );
  return createHash("sha256")
    .update(
      JSON.stringify({
        sources: sources
          .sort()
          .map((path) => [relative(root, path), digest(path)]),
        binaryen: binaryenVersion(),
        environment,
        platform: process.platform,
        architecture: process.arch,
      }),
    )
    .digest("hex");
}
type BuildCache = { fingerprint: string; outputs: [string, string][] };
function cached(key: string): boolean {
  try {
    const cache = JSON.parse(readFileSync(cacheFile, "utf8")) as BuildCache;
    return (
      cache.fingerprint === key &&
      cache.outputs.length > 0 &&
      cache.outputs.every(
        ([path, hash]) => digest(resolve(output, path)) === hash,
      )
    );
  } catch {
    return false;
  }
}
function run(command: string, args: string[], env = process.env): void {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", env });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

async function runAsync(
  command: string,
  args: string[],
  env = process.env,
): Promise<void> {
  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd: root, stdio: "inherit", env });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`${command} exited with status ${code ?? 1}`));
    });
  });
}

switch (process.argv[2]) {
  case "build": {
    const key = fingerprint();
    if (!process.argv.includes("--force") && cached(key)) {
      checkPayload();
      process.stdout.write(
        "Typing engine bindings verified; build cache hit\n",
      );
      break;
    }
    const cargoToml = readFileSync(resolve(root, "Cargo.toml"), "utf8");
    const bindingVersion = /^wasm-bindgen\s*=\s*"=?([^"]+)"/m.exec(
      cargoToml,
    )?.[1];
    if (bindingVersion === undefined) {
      throw new Error(
        "Unable to read pinned wasm-bindgen version from Cargo.toml",
      );
    }
    const installed = spawnSync("wasm-bindgen", ["--version"], {
      encoding: "utf8",
    });
    if (installed.stdout?.trim() !== `wasm-bindgen ${bindingVersion}`) {
      run("cargo", [
        "install",
        "wasm-bindgen-cli",
        "--version",
        bindingVersion,
        "--locked",
      ]);
    }
    // The audit binding is a separate module: only the server and the event
    // log viewer load it, so the typing payload budget stays untouched.
    const bindings = [
      { crate: "typing-engine-wasm", name: "engine" },
      { crate: "typing-audit-wasm", name: "audit" },
    ];
    run("cargo", [
      "build",
      "--locked",
      "--profile",
      "wasm",
      "--target-dir",
      resolve(root, "target"),
      "--target",
      "wasm32-unknown-unknown",
      ...bindings.flatMap(({ crate }) => ["-p", crate]),
    ]);
    const staging = mkdtempSync(
      resolve(root, "target/typing-engine-bindings-"),
    );
    const binaryen = dirname(
      createRequire(import.meta.url).resolve("binaryen/package.json"),
    );
    const wasmOptJobs: Promise<void>[] = [];
    for (const { crate, name } of bindings) {
      run("wasm-bindgen", [
        "--target",
        "web",
        "--out-dir",
        staging,
        "--out-name",
        name,
        resolve(
          root,
          `target/wasm32-unknown-unknown/wasm/${crate.replaceAll("-", "_")}.wasm`,
        ),
      ]);
      const wasm = resolve(staging, `${name}_bg.wasm`);
      if (name === "audit") {
        // Audit has no retained handles. Permit replacing a trapped instance;
        // browser session bindings must never reset beneath live handles.
        const glue = resolve(staging, "audit.js");
        const glueSource = readFileSync(glue, "utf8");
        if (!/\blet\b[^;]*\bwasm\b/.test(glueSource)) {
          throw new Error(
            "Generated audit.js no longer declares mutable `wasm`",
          );
        }
        const cachedMemories = [
          ...new Set(
            [
              ...glueSource.matchAll(/\blet\s+(cached[A-Za-z0-9_]*Memory0)\b/g),
            ].map((match) => match[1]),
          ),
        ];
        if (cachedMemories.length === 0) {
          throw new Error(
            "Generated audit.js no longer declares cached*Memory0 bindings",
          );
        }
        const resetStatements = [
          "wasm = undefined;",
          ...cachedMemories.map((binding) => `${binding} = null;`),
        ].join(" ");
        writeFileSync(
          glue,
          `${glueSource}\nexport function isInitialized() { return wasm !== undefined; }\nexport function resetBindings() { ${resetStatements} }\n`,
        );
        const declarations = resolve(staging, "audit.d.ts");
        writeFileSync(
          declarations,
          `${readFileSync(declarations, "utf8")}\nexport function isInitialized(): boolean;\nexport function resetBindings(): void;\n`,
        );
      }
      wasmOptJobs.push(
        runAsync(process.execPath, [
          resolve(binaryen, "bin/wasm-opt"),
          wasm,
          "-Oz",
          "--converge",
          "--enable-bulk-memory",
          "--enable-nontrapping-float-to-int",
          "--enable-sign-ext",
          "--enable-multivalue",
          "--enable-reference-types",
          "-o",
          wasm,
        ]),
      );
    }
    await Promise.all(wasmOptJobs);
    run("cargo", [
      "run",
      "--locked",
      "--quiet",
      "-p",
      "typing-engine",
      "--bin",
      "export-bindings",
      "--",
      resolve(staging, "types"),
    ]);
    // Keep the prior declarations available throughout compilation/optimization.
    // Publish only complete files, then remove obsolete generated output.
    const produced = new Set(
      files(staging).map((path) => relative(staging, path)),
    );
    for (const path of produced) {
      const destination = resolve(output, path);
      mkdirSync(dirname(destination), { recursive: true });
      renameSync(resolve(staging, path), destination);
    }
    for (const path of files(output)) {
      if (path !== cacheFile && !produced.has(relative(output, path))) {
        rmSync(path);
      }
    }
    rmSync(staging, { recursive: true, force: true });
    const cache: BuildCache = {
      fingerprint: key,
      outputs: files(output)
        .filter(
          (path) =>
            path !== cacheFile && !path.includes("build-cache.json.tmp-"),
        )
        .map((path) => [relative(output, path), digest(path)]),
    };
    const temporary = `${cacheFile}.tmp-${process.pid}`;
    writeFileSync(temporary, JSON.stringify(cache));
    renameSync(temporary, cacheFile);
    checkPayload();
    break;
  }
  case "browser": {
    const migrationSpecs = [
      "engine-proof.migration.ts",
      "engine-content-website.migration.ts",
      "engine-results-website.migration.ts",
      "engine-lifecycle.migration.ts",
      "engine-website.migration.ts",
    ];
    const paritySpecs = [
      "engine-input-contract.spec.ts",
      "engine-input-observations.spec.ts",
    ];
    for (const spec of [...migrationSpecs, ...paritySpecs]) {
      const path = resolve(root, "frontend/e2e", spec);
      if (!existsSync(path)) {
        throw new Error(`Missing engine browser spec: ${relative(root, path)}`);
      }
    }
    run("vp", ["run", "--filter", "@caret/frontend", "build:start"], {
      ...process.env,
      CARET_ENGINE_PROOF: "true",
    });
    run("vp", [
      "run",
      "--filter",
      "@caret/frontend",
      "benchmark-migration",
      ...migrationSpecs,
    ]);
    run("vp", [
      "-C",
      "frontend",
      "exec",
      "playwright",
      "test",
      "--config",
      "playwright.start.config.ts",
      "--project=typing-parity",
      ...paritySpecs,
    ]);
    break;
  }
  case "parity":
    run("vp", ["run", "engine:test"]);
    run("vp", ["run", "engine:test:wasm"]);
    break;
  case "test":
    run("cargo", ["test", "--locked", "--workspace"]);
    break;
  case "lint":
    run("cargo", [
      "clippy",
      "--locked",
      "--workspace",
      "--all-targets",
      "--",
      "-D",
      "warnings",
    ]);
    break;
  case "fmt":
    run("cargo", ["fmt", "--all", "--check"]);
    break;
  case "fmt-fix":
    run("cargo", ["fmt", "--all"]);
    break;
  default:
    throw new Error(
      "Usage: vp run engine:build|engine:test|engine:test:wasm|engine:parity|engine:lint|engine:fmt|engine:fmt-fix",
    );
}
