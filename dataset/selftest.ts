/** Checks duplicate detection and first-pass labels with no network: npm run dataset:selftest */
import { appendFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { Store, dhash, fileName, sha256, type Record } from "./store";
import { autoLabels } from "./vocab";
import { licenceForImage } from "./licences";

function picture(svgShape: string): Promise<Buffer> {
  const svg = `<svg width="400" height="500"><rect width="400" height="500" fill="#eee"/>${svgShape}</svg>`;
  return sharp(Buffer.from(svg)).jpeg().toBuffer();
}

function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
  if (!ok) process.exitCode = 1;
}

async function main() {
  const a = await picture(`<circle cx="120" cy="140" r="90" fill="#222"/><rect x="220" y="300" width="120" height="160" fill="#844"/>`);
  const aSmaller = await sharp(a).resize(300).jpeg({ quality: 45 }).toBuffer();
  const b = await picture(`<rect x="40" y="40" width="140" height="420" fill="#222"/><circle cx="300" cy="120" r="60" fill="#448"/>`);

  const dir = mkdtempSync(path.join(tmpdir(), "dataset-selftest-"));
  const store = await Store.open(dir);
  store.add({ id: "a", sha256: sha256(a), dhash: await dhash(a) } as Record);

  // store.duplicate is the check the collector runs before saving each image
  check("same id is skipped as already seen", store.duplicate("a", "x", "0000000000000000") === "seen");
  check("same file under a new id is caught as an exact copy", store.duplicate("a2", sha256(a), await dhash(a)) === "exact");
  check("resized, re-compressed copy is caught as a look-alike", store.duplicate("a3", sha256(aSmaller), await dhash(aSmaller)) === "lookalike");
  check("a different picture is kept", store.duplicate("b", sha256(b), await dhash(b)) === null);

  appendFileSync(store.manifestPath, '{"id":"half-writ');
  const reopened = await Store.open(dir);
  check("a half-written manifest line is skipped on reopen", reopened.skippedLines === 1 && reopened.ids.has("a"));
  check("ids that clean up to the same name get different files", fileName("x/1") !== fileName("x?1"));

  const l1 = autoLabels("Evening dress, House of Worth, silk satin with lace, 1895 (The Met)");
  check("finds garment, fabric, designer and decade", l1.garments.includes("evening dress") && l1.fabrics.includes("lace") && l1.designers.includes("Worth") && l1.era === "1890s");
  const l2 = autoLabels("Coat, wool, late 19th century");
  check("finds century when there is no year", l2.era === "19th century" && l2.garments.includes("coat"));

  check("CC0 image from a review source becomes trainable", licenceForImage("europeana", "http://creativecommons.org/publicdomain/zero/1.0/").trainable === "yes");
  check("in-copyright image from a review source stays review", licenceForImage("europeana", "http://rightsstatements.org/vocab/InC/1.0/").trainable === "review");
  check("an in-copyright image from a 'yes' source goes to review", licenceForImage("met", "© The designer").trainable === "review");
  check("a 'no' source stays no even if the image says CC0", licenceForImage("vam", "CC0").trainable === "no");
}

main();
