import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "src");
const output = path.join(root, "dist");

function readEnvFile(contents) {
  const values = {};
  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[1].startsWith("#")) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "");
    }
    values[match[1]] = value;
  }
  return values;
}

const localEnv = {};
for (const file of [".env", ".env.local"]) {
  try { Object.assign(localEnv, readEnvFile(await readFile(path.join(root, file), "utf8"))); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
}

const hostedBuild = process.env.NODE_ENV === "production" || process.env.VERCEL === "1";
const apiUrl = process.env.VITE_API_URL || localEnv.VITE_API_URL ||
  (hostedBuild ? "" : "http://127.0.0.1:8000");
if (!apiUrl) throw new Error("Set VITE_API_URL to the deployed FastAPI base URL before building for production.");
let parsed;
try { parsed = new URL(apiUrl); }
catch { throw new Error("VITE_API_URL must be a complete http:// or https:// URL."); }
if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
  throw new Error("VITE_API_URL must be a public http:// or https:// origin without credentials, query, or fragment.");
}

if (hostedBuild && parsed.protocol !== "https:") {
  throw new Error("VITE_API_URL must use HTTPS for a hosted build.");
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(source, output, { recursive: true, filter: (entry) => path.basename(entry) !== ".nojekyll" });
await writeFile(path.join(output, "config.js"),
  `// Generated from VITE_API_URL during the frontend build.\nwindow.HVAC_API_URL = ${JSON.stringify(parsed.origin + parsed.pathname.replace(/\/$/, ""))};\n`);
console.log(`Built static dashboard in dist/ (API: ${parsed.origin}).`);
