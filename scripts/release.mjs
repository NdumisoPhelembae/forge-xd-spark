// Releases a finished build without taking the live site down (9 December 2026).
//
// `vite build` empties and refills .output, which used to be the folder the live
// server ran from, so for the minute or two of every deploy pages failed with
// "This page didn't load". The server now runs from .output-live. This script
// runs after the build has finished:
//
// 1. Copies the new build into .output-next.
// 2. Carries over the files of recent earlier builds that the new one no longer
//    has (hashed server chunks and browser assets), so the old process and pages
//    already open in a browser still find what they load in the seconds before
//    the restart. Files older than KEEP_DAYS are left behind.
// 3. Swaps .output-next into .output-live with two renames.
//
// Plain Node, no dependencies. Safe to run where there is no build (does nothing).
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  copyFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";

const ROOT = process.cwd();
const BUILD = join(ROOT, ".output");
const NEXT = join(ROOT, ".output-next");
const LIVE = join(ROOT, ".output-live");
const OLD = join(ROOT, ".output-old");
const KEEP_DAYS = 7;

/** Every file under a folder, as paths relative to it. */
function filesUnder(dir, base = dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(path, base));
    else if (entry.isFile()) out.push(relative(base, path));
  }
  return out;
}

if (!existsSync(join(BUILD, "server", "index.mjs"))) {
  console.log("release: no finished build in .output, nothing to release");
  process.exit(0);
}

rmSync(NEXT, { recursive: true, force: true });
rmSync(OLD, { recursive: true, force: true });
cpSync(BUILD, NEXT, { recursive: true });

let carried = 0;
if (existsSync(LIVE)) {
  const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
  for (const file of filesUnder(LIVE)) {
    // Only hashed build files: never an older index.mjs, nitro.json or package.json.
    if (!/^(server\/(_ssr|_libs|chunks|_chunks)|public\/assets)\//.test(file)) continue;
    const target = join(NEXT, file);
    if (existsSync(target)) continue;
    const source = join(LIVE, file);
    const stat = statSync(source);
    if (stat.mtimeMs < cutoff) continue;
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(source, target);
    // Keep the original date, so a carried file still ages out after KEEP_DAYS.
    utimesSync(target, stat.atime, stat.mtime);
    carried += 1;
  }
  renameSync(LIVE, OLD);
}
renameSync(NEXT, LIVE);
rmSync(OLD, { recursive: true, force: true });
console.log(`release: build is in .output-live (${carried} earlier files kept for open pages)`);
