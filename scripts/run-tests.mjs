import { spawnSync } from "node:child_process";

const args = new Set(process.argv.slice(2));
const backendOnly = args.has("--backend-only");

const checks = backendOnly
  ? [runDenoBackendTests]
  : [runTypecheck, runSupportedModesQa, runPendingSignupStorageQa, runDenoBackendTests];

let skipped = 0;

for (const check of checks) {
  const result = check();
  if (result === "skipped") {
    skipped += 1;
  }
}

if (skipped > 0) {
  console.log(`\nCompleted available checks. Skipped ${skipped} check${skipped === 1 ? "" : "s"} due to missing local tooling.`);
} else {
  console.log("\nCompleted all available checks successfully.");
}

function runTypecheck() {
  run("TypeScript", ["npx", "tsc", "--noEmit"]);
}

function runSupportedModesQa() {
  run("Supported Modes QA", [
    "node",
    "--experimental-strip-types",
    "./scripts/qa-supported-modes.mjs",
  ]);
}

function runPendingSignupStorageQa() {
  run("Pending Signup Storage QA", [
    "node",
    "--experimental-strip-types",
    "./scripts/qa-pending-signup-storage.mjs",
  ]);
}

function runDenoBackendTests() {
  const denoCommand = hasCommand("deno")
    ? ["deno"]
    : hasCommand("npx")
      ? ["npx", "--yes", "deno-bin@2.1.4"]
      : null;

  if (!denoCommand) {
    console.log("\nSkipping Deno backend tests because Deno and npx are not installed.");
    return "skipped";
  }

  run("Deno Backend Tests", [
    ...denoCommand,
    "test",
    ".\\supabase\\functions\\shared\\__tests__",
  ]);
}

function run(label, command) {
  console.log(`\n== ${label} ==`);

  const result = process.platform === "win32"
    ? spawnSync("cmd.exe", ["/d", "/s", "/c", command.map(quoteForCmd).join(" ")], {
      stdio: "inherit",
      windowsHide: false,
    })
    : spawnSync(command[0], command.slice(1), {
      stdio: "inherit",
    });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function hasCommand(command) {
  const check = process.platform === "win32"
    ? spawnSync("cmd.exe", ["/d", "/s", "/c", `where ${command}`], {
      stdio: "ignore",
      windowsHide: true,
    })
    : spawnSync("sh", ["-lc", `command -v ${command}`], {
      stdio: "ignore",
    });

  return check.status === 0;
}

function quoteForCmd(value) {
  if (!value) {
    return "\"\"";
  }

  return /[\s"&^|<>]/.test(value)
    ? `"${value.replace(/"/g, "\"\"")}"`
    : value;
}
