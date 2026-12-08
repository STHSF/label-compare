import fs from "node:fs";
import path from "node:path";

const mode = process.argv[2];
const root = process.cwd();
const src = path.join(root, "dev-only", "api");
const dest = path.join(root, "src", "app", "api");

if (mode === "on") {
  fs.cpSync(src, dest, { recursive: true });
  console.log("Dev proxy enabled at src/app/api/proxy");
} else if (mode === "off") {
  fs.rmSync(dest, { recursive: true, force: true });
  console.log("Dev proxy removed for static export");
} else {
  console.error("usage: node scripts/sync-proxy.mjs on|off");
  process.exit(1);
}
