#!/usr/bin/env node
// SkillSwap Campus - local static-site / discovery check.
//
//   node tests/check-static-site.mjs
//
// Simulates a GitHub Pages *project* deployment (the site served from a
// sub-path, e.g. https://<user>.github.io/open-agentic-web-skillswap/) and
// verifies, offline, that the discovery chain resolves inside that
// sub-path to files in this repo that parse as JSON and agree with each
// other. It does not fetch the live site: a green run means the artifact
// is correct, not that the deployed copy is current.
//
// Why .nojekyll matters: Pages runs Jekyll by default, and Jekyll drops
// dot-directories such as .well-known/ from the published artifact - the
// discovery file then 404s even though it exists in the repo. An empty
// .nojekyll at the publish root disables Jekyll so the folder is served
// as-is. This check fails if .nojekyll disappears.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];
const ok = (cond, label) => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}`);
  if (!cond) failures.push(label);
};

// Simulated deployment base: project sub-path, not the domain root.
const base = new URL("https://example.invalid/open-agentic-web-skillswap/");
function repoFileFor(url) {
  if (!url.pathname.startsWith(base.pathname)) return null;
  const rel = decodeURIComponent(url.pathname.slice(base.pathname.length));
  const abs = path.join(root, rel);
  return abs.startsWith(root) ? abs : null;
}
function readJsonAt(url, label) {
  const file = repoFileFor(url);
  ok(file !== null, `${label}: resolves inside the project sub-path (${url.pathname})`);
  if (!file) return null;
  ok(fs.existsSync(file), `${label}: file exists in repo (${path.relative(root, file)})`);
  if (!fs.existsSync(file)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    ok(true, `${label}: parses as JSON`);
    return parsed;
  } catch (e) {
    ok(false, `${label}: parses as JSON (${e.message})`);
    return null;
  }
}

// 1. Jekyll must be disabled, or .well-known/ is dropped from the artifact.
ok(fs.existsSync(path.join(root, ".nojekyll")),
  ".nojekyll exists at publish root (otherwise Jekyll drops .well-known/)");

// 2. Discovery chain, resolved relative to each document's own URL.
const discoveryUrl = new URL(".well-known/agent-network.json", base);
const discovery = readJsonAt(discoveryUrl, "discovery .well-known/agent-network.json");
let manifest = null, network = null;
if (discovery) {
  ok(typeof discovery.manifest === "string" && typeof discovery.network_definition === "string",
    "discovery: names manifest and network_definition");
  manifest = readJsonAt(new URL(discovery.manifest, discoveryUrl), "manifest (via discovery)");
  network = readJsonAt(new URL(discovery.network_definition, discoveryUrl), "network definition (via discovery)");
}
if (manifest && discovery) {
  const net = (manifest.networks || [])[0] || {};
  ok(net.name === discovery.name && net.front_man === discovery.front_man,
    `manifest/discovery agree on network + front agent (${discovery.name}/${discovery.front_man})`);
  const manifestUrl = new URL(discovery.manifest, discoveryUrl);
  const viaManifest = readJsonAt(new URL(net.hocon, manifestUrl), "network definition (via manifest hocon)");
  if (viaManifest && network)
    ok(JSON.stringify(viaManifest) === JSON.stringify(network),
      "manifest and discovery point at the same network definition");
}
if (network && discovery) {
  const front = (network.tools || []).find((t) => t.name === discovery.front_man);
  ok(Boolean(front), `network defines front agent ${discovery.front_man}`);
}

// 3. Every published JSON document parses; page assets exist.
for (const f of ["agent-manifest.json", "agent-mcp.json", "links.json",
                 "skillswap_campus.network.json", ".well-known/agent-network.json"]) {
  try { JSON.parse(fs.readFileSync(path.join(root, f), "utf8")); ok(true, `${f} parses`); }
  catch (e) { ok(false, `${f} parses (${e.message})`); }
}
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
for (const ref of [...index.matchAll(/(?:src|href)="([^"#]+)"/g)].map((m) => m[1])) {
  if (/^[a-z]+:/i.test(ref)) continue;
  ok(fs.existsSync(path.join(root, ref)), `index.html reference exists: ${ref}`);
}

console.log(failures.length
  ? `\n${failures.length} static-site check(s) failed`
  : "\nstatic-site discovery check: all ok (local artifact only; live deployment not fetched)");
process.exit(failures.length ? 1 : 0);
