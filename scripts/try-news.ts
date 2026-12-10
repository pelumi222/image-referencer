// Temporary: checks each news outlet from a CI runner (removed before merge)
import { OUTLETS, searchOutlet } from "../src/lib/sources/news";
import { getHtml } from "../src/lib/sources/util";

async function main() {
  for (const q of ["prada", "denim"]) {
    console.log(`\n### ${q}`);
    for (const o of OUTLETS) {
      try {
        const r = await searchOutlet(o, q);
        console.log(`${o.id}: ${r.length}`);
        for (const x of r.slice(0, 2)) console.log(`   ${x.alt.slice(0, 60)} | ${x.link.slice(0, 80)}`);
        if (!r.length && q === "prada") {
          try {
            const html = await getHtml(o.searchUrl(q));
            const imgs = (html.match(/<img\b/g) ?? []).length;
            const next = /__NEXT_DATA__|__NUXT__|window\.__/.test(html);
            const api = [...new Set([...html.matchAll(/["'](\/?[a-z0-9/_-]*(?:api|graphql|search)[a-z0-9/_.-]*)["']/gi)].map((m) => m[1]))].slice(0, 8);
            console.log(`   page ${html.length}b imgs=${imgs} jsdata=${next} hints=${api.join(" ")}`);
          } catch (e) {
            console.log(`   page error: ${(e as Error).message}`);
          }
        }
      } catch (e) {
        console.log(`${o.id}: ERROR ${(e as Error).message}`);
      }
    }
  }
}
main();
