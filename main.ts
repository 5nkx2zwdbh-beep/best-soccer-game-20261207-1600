// Harbor Cup — hand-in program for the make.fun soccer bounty.
// Copies game/ and screenshots/ into the output directory and writes
// dossier.json with the kit's own buildDossier, byte for byte.

import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

const root = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

const CAPS = {
  text_max_bytes: 160 * 1024,
  screenshots: { max: 4, max_bytes: 256 * 1024 },
  game_max_files: 993,
  game_max_bytes: 48 * 1024 * 1024,
  game_path_max_bytes: 1000,
};

function copyTree(name: string): void {
  const from = join(root, name);
  if (!existsSync(from)) throw new Error("missing " + name + "/ beside main.ts");
  cpSync(from, join(outDir, name), { recursive: true });
}

mkdirSync(outDir, { recursive: true });
copyTree("game");
copyTree("screenshots");

const dossier = buildDossier(root, CAPS);
writeFileSync(join(outDir, "dossier.json"), dossier);
console.log("Harbor Cup: dossier.json written (" + dossier.length + " bytes) to " + outDir);
