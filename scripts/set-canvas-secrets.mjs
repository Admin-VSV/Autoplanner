import { spawnSync } from "node:child_process";

const projectRef = process.env.SUPABASE_PROJECT_REF?.trim() || "ywnnxsfztmjmpyauzlry";
const accessToken = process.env.SUPABASE_ACCESS_TOKEN?.trim() || "";
const clientId = process.env.CANVAS_CLIENT_ID?.trim() || "";
const clientSecret = process.env.CANVAS_CLIENT_SECRET?.trim() || "";
const redirectUri = process.env.CANVAS_REDIRECT_URI?.trim() ||
  "https://ywnnxsfztmjmpyauzlry.supabase.co/functions/v1/canvas-oauth-callback";

if (!accessToken) {
  fail("Missing SUPABASE_ACCESS_TOKEN.");
}

if (!clientId) {
  fail("Missing CANVAS_CLIENT_ID.");
}

if (!clientSecret) {
  fail("Missing CANVAS_CLIENT_SECRET.");
}

const env = {
  ...process.env,
  SUPABASE_PROJECT_REF: projectRef,
  SUPABASE_ACCESS_TOKEN: accessToken,
};

const args = [
  "--yes",
  "supabase@2.85.0",
  "secrets",
  "set",
  `CANVAS_CLIENT_ID=${clientId}`,
  `CANVAS_CLIENT_SECRET=${clientSecret}`,
  `CANVAS_REDIRECT_URI=${redirectUri}`,
];

const result = process.platform === "win32"
  ? spawnSync("cmd.exe", ["/d", "/s", "/c", buildWindowsCommand(args)], {
    env,
    stdio: "inherit",
    windowsHide: false,
  })
  : spawnSync("npx", args, { env, stdio: "inherit" });

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log("\nCanvas secrets are now set in Supabase.");

function buildWindowsCommand(args) {
  return ["npx", ...args].map(quoteForWindowsCmd).join(" ");
}

function quoteForWindowsCmd(value) {
  if (!value) {
    return "\"\"";
  }

  return /[\s\"&^|<>]/.test(value)
    ? `"${value.replace(/"/g, "\"\"")}"`
    : value;
}

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}
