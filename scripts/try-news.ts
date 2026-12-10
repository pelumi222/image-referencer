// Temporary: checks each news outlet from a CI runner (removed before merge)
import { OUTLETS } from "../src/lib/sources/news";
import { newsOutlets } from "../src/lib/sources/news";

async function main() {
  for (const q of ["prada", "denim"]) {
    const r = await newsOutlets.search(q, 1);
    const by: Record<string, number> = {};
    for (const x of r.results) { const o = x.id.split("-")[1]; by[o] = (by[o] ?? 0) + 1; }
    console.log(`\n### ${q}: ${r.results.length} results`);
    for (const o of OUTLETS) console.log(`${o.id}: ${by[o.id] ?? 0}`);
    for (const o of OUTLETS) {
      const s = r.results.filter((x) => x.id.startsWith(`news-${o.id}-`)).slice(0, 2);
      for (const x of s) console.log(`  ${o.id} | ${x.alt.slice(0, 70)} | ${x.thumb.slice(0, 100)} | ${x.link.slice(0, 90)}`);
    }
  }
}
main();
