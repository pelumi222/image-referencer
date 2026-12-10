import type { SearchImage } from "@/lib/search";
import type { SourceDef } from "./types";
import { PAGE_SIZE, coreQuery, getJson, mapSettled } from "./util";

/* ---------------- The Met, Costume Institute (department 8) ---------------- */

type MetObject = {
  objectID: number;
  title?: string;
  objectName?: string;
  objectDate?: string;
  artistDisplayName?: string;
  primaryImage?: string;
  primaryImageSmall?: string;
  objectURL?: string;
};

export const met: SourceDef = {
  id: "met",
  name: "The Met Costume Institute",
  kind: "api",
  description: "Historic garments and accessories",
  async search(q, page) {
    const url = new URL("https://collectionapi.metmuseum.org/public/collection/v1.1/search");
    url.searchParams.set("departmentId", "8");
    url.searchParams.set("hasImages", "true");
    url.searchParams.set("q", coreQuery(q));
    // Many Costume Institute pieces are still in copyright and come without an image, so look at 3x as many
    const batch = PAGE_SIZE * 3;
    url.searchParams.set("offset", String((page - 1) * batch));
    url.searchParams.set("limit", String(batch));
    const found = await getJson<{ total: number; objectIDs: number[] | null }>(url);
    const ids = found.objectIDs ?? [];
    const objects = await mapSettled(
      ids,
      (id) =>
        getJson<MetObject>(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`, {
          next: { revalidate: 604800 },
        }),
      12,
    );
    return {
      hasMore: page * batch < found.total,
      results: objects
        .filter((o) => o.primaryImageSmall)
        .map(
          (o): SearchImage => ({
            id: `met-${o.objectID}`,
            thumb: o.primaryImageSmall!,
            full: o.primaryImage || o.primaryImageSmall!,
            width: 600,
            height: 800,
            alt: o.title || o.objectName || "Costume Institute object",
            credit: `${o.title ?? "Object"}${o.artistDisplayName ? `, ${o.artistDisplayName}` : ""}${o.objectDate ? `, ${o.objectDate}` : ""} (The Met)`,
            link: o.objectURL || `https://www.metmuseum.org/art/collection/search/${o.objectID}`,
            licence: "CC0",
            source: "met",
          }),
        ),
    };
  },
};

/* ---------------- Rijksmuseum (new Linked Art API, no key) ---------------- */

type LinkedArtSearch = { partOf?: { totalItems?: number }; orderedItems?: { id: string }[] };
type LinkedArtObject = {
  id: string;
  identified_by?: { type: string; content?: string; language?: { id: string }[] }[];
  subject_of?: { digitally_carried_by?: { access_point?: { id: string }[] }[] }[];
};

const RIJKS_TYPES = ["clothing", "costume", "dress", "fashion plate"];

export const rijksmuseum: SourceDef = {
  id: "rijksmuseum",
  name: "Rijksmuseum",
  kind: "api",
  description: "Dutch dress, textiles and fashion plates",
  async search(q, page) {
    const desc = coreQuery(q);
    // The search returns up to 100 ids per type; we take the first page of each and slice it.
    const lists = await mapSettled(RIJKS_TYPES, async (type) => {
      const url = new URL("https://data.rijksmuseum.nl/search/collection");
      url.searchParams.set("type", type);
      url.searchParams.set("description", desc);
      url.searchParams.set("imageAvailable", "true");
      const json = await getJson<LinkedArtSearch>(url, { next: { revalidate: 86400 } });
      return (json.orderedItems ?? []).map((i) => i.id);
    });
    const all = [...new Set(lists.flat())];
    const slice = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const objects = await mapSettled(slice, async (id) => {
      const obj = await getJson<LinkedArtObject>(id.replace("id.rijksmuseum.nl", "data.rijksmuseum.nl"), {
        headers: { Accept: "application/ld+json" },
        next: { revalidate: 604800 },
      });
      const image = obj.subject_of?.flatMap((s) => s.digitally_carried_by ?? []).flatMap((d) => d.access_point ?? [])[0]?.id;
      if (!image) return null;
      const names = (obj.identified_by ?? []).filter((n) => n.type === "Name" && n.content);
      const english = names.find((n) => n.language?.some((l) => l.id.endsWith("300388277")));
      const title = (english ?? names[1] ?? names[0])?.content ?? "Rijksmuseum object";
      const base = image.replace(/\/full\/max\/0\/default\.jpg$/, "");
      return {
        id: `rijks-${id.split("/").pop()}`,
        thumb: `${base}/full/600,/0/default.jpg`,
        full: `${base}/full/1600,/0/default.jpg`,
        width: 600,
        height: 800,
        alt: title,
        credit: `${title} (Rijksmuseum, public domain)`,
        link: id,
        licence: "Public domain",
        source: "rijksmuseum",
      } satisfies SearchImage;
    });
    return { hasMore: page * PAGE_SIZE < all.length, results: objects };
  },
};

/* ---------------- V&A (category "Fashion") ---------------- */

type VamRecord = {
  systemNumber: string;
  objectType?: string;
  _primaryTitle?: string;
  _primaryMaker?: { name?: string };
  _primaryDate?: string;
  _images?: { _iiif_image_base_url?: string; _primary_thumbnail?: string };
};

export const vam: SourceDef = {
  id: "vam",
  name: "V&A",
  kind: "api",
  description: "Dress, textiles and fashion design",
  async search(q, page) {
    const url = new URL("https://api.vam.ac.uk/v2/objects/search");
    url.searchParams.set("q", coreQuery(q));
    url.searchParams.set("images_exist", "1");
    url.searchParams.set("id_category", "THES48957"); // Fashion
    url.searchParams.set("page_size", String(PAGE_SIZE));
    url.searchParams.set("page", String(page));
    const json = await getJson<{ info: { pages: number }; records: VamRecord[] }>(url);
    return {
      hasMore: page < json.info.pages,
      results: json.records
        .filter((r) => r._images?._iiif_image_base_url)
        .map((r): SearchImage => {
          const base = r._images!._iiif_image_base_url!;
          const title = r._primaryTitle || r.objectType || "V&A object";
          return {
            id: `vam-${r.systemNumber}`,
            thumb: `${base}full/!600,600/0/default.jpg`,
            full: `${base}full/!1600,1600/0/default.jpg`,
            width: 600,
            height: 800,
            alt: title,
            credit: `${title}${r._primaryMaker?.name ? `, ${r._primaryMaker.name}` : ""}${r._primaryDate ? `, ${r._primaryDate}` : ""} (© Victoria and Albert Museum, London)`,
            link: `https://collections.vam.ac.uk/item/${r.systemNumber}/`,
            licence: "© V&A, non-commercial use only",
            source: "vam",
          };
        }),
    };
  },
};

/* ---------------- Smithsonian Open Access, incl. Cooper Hewitt ---------------- */

type SiRow = {
  id: string;
  title?: string;
  unitCode?: string;
  content?: {
    descriptiveNonRepeating?: {
      record_link?: string;
      online_media?: { media?: { thumbnail?: string; content?: string; type?: string }[] };
      data_source?: string;
      metadata_usage?: { access?: string };
    };
  };
};

export const smithsonian: SourceDef = {
  id: "smithsonian",
  name: "Smithsonian and Cooper Hewitt",
  kind: "api",
  description: "Costume, textiles and design archives",
  envKeys: ["SMITHSONIAN_API_KEY"],
  async search(q, page) {
    const url = new URL("https://api.si.edu/openaccess/api/v1.0/search");
    const fashion =
      '(topic:"Clothing and dress" OR topic:"Fashion" OR topic:"Costume" OR object_type:"Costume" OR object_type:"Dresses" OR object_type:"Fashion plates")';
    url.searchParams.set("q", `${coreQuery(q)} AND online_media_type:"Images" AND ${fashion}`);
    url.searchParams.set("start", String((page - 1) * PAGE_SIZE));
    url.searchParams.set("rows", String(PAGE_SIZE));
    url.searchParams.set("api_key", process.env.SMITHSONIAN_API_KEY!);
    const json = await getJson<{ response: { rowCount: number; rows: SiRow[] } }>(url);
    const results: SearchImage[] = [];
    for (const r of json.response.rows) {
      const d = r.content?.descriptiveNonRepeating;
      const m = d?.online_media?.media?.find((x) => x.type === "Images" && x.content);
      if (!m) continue;
      results.push({
        id: `si-${r.id}`,
        thumb: m.thumbnail || m.content!,
        full: m.content!,
        width: 600,
        height: 800,
        alt: r.title || "Smithsonian object",
        credit: `${r.title ?? "Object"} (${d?.data_source ?? "Smithsonian"})`,
        link: d?.record_link || "https://www.si.edu/openaccess",
        licence: d?.metadata_usage?.access || "Smithsonian Open Access",
        source: "smithsonian",
      });
    }
    return { hasMore: page * PAGE_SIZE < json.response.rowCount, results };
  },
};

/* ---------------- Paris Musées (incl. Palais Galliera) ---------------- */

/** Paris Musées titles are French: translate common garment words so English searches still match. */
const FR: Record<string, string> = {
  dress: "robe",
  gown: "robe",
  coat: "manteau",
  jacket: "veste",
  hat: "chapeau",
  shoe: "chaussure",
  shoes: "chaussures",
  skirt: "jupe",
  shirt: "chemise",
  blouse: "corsage",
  corset: "corset",
  suit: "costume",
  fashion: "mode",
  bag: "sac",
  fan: "éventail",
  glove: "gant",
  gloves: "gants",
  lace: "dentelle",
  silk: "soie",
  wedding: "mariée",
  evening: "soir",
  cape: "cape",
  veil: "voile",
};

type PmEntity = {
  title?: string;
  absolutePath?: string;
  fieldVisuels?: { entity?: { name?: string; publicUrl?: string; vignette?: string } }[];
  fieldMusee?: { entity?: { name?: string } };
};

export async function searchParisMusees(q: string, page: number, onlyGalliera: boolean) {
  const term = coreQuery(q)
    .toLowerCase()
    .split(/\s+/)
    .map((w) => FR[w] ?? w)
    .join(" ");
  const conditions = [{ field: "title", value: `%${term}%`, operator: "LIKE" }];
  if (onlyGalliera) conditions.push({ field: "field_musee", value: "Palais Galliera", operator: "LIKE" });
  const query = `query($offset:Int,$limit:Int,$conditions:[ConditionInput]){
    nodeQuery(offset:$offset, limit:$limit, filter:{conjunction:AND, conditions:$conditions}){
      count
      entities{ ... on NodeOeuvre { title absolutePath
        fieldVisuels{ entity{ name publicUrl vignette } }
        fieldMusee{ entity{ name } } } }
    }
  }`;
  const json = await getJson<{ data?: { nodeQuery?: { count: number; entities: PmEntity[] } }; errors?: { message: string }[] }>(
    "https://apicollections.parismusees.paris.fr/graphql",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "auth-token": process.env.PARIS_MUSEES_TOKEN! },
      body: JSON.stringify({ query, variables: { offset: (page - 1) * PAGE_SIZE, limit: PAGE_SIZE, conditions } }),
    },
  );
  if (json.errors?.length) throw new Error(`Paris Musées: ${json.errors[0].message}`);
  const nq = json.data?.nodeQuery;
  const results: SearchImage[] = [];
  for (const e of nq?.entities ?? []) {
    const v = e.fieldVisuels?.find((x) => x.entity?.publicUrl)?.entity;
    if (!v?.publicUrl) continue;
    results.push({
      id: `pm-${e.absolutePath ?? v.publicUrl}`,
      thumb: v.vignette || v.publicUrl,
      full: v.publicUrl,
      width: 600,
      height: 800,
      alt: e.title || "Paris Musées",
      credit: `${e.title ?? "Œuvre"} (${e.fieldMusee?.entity?.name ?? "Paris Musées"})`,
      link: e.absolutePath || "https://www.parismuseescollections.paris.fr",
      licence: "See Paris Musées (CC0 for public-domain works)",
      source: onlyGalliera ? "galliera" : "parismusees",
    });
  }
  return { hasMore: page * PAGE_SIZE < (nq?.count ?? 0), results };
}

export const parisMusees: SourceDef = {
  id: "parismusees",
  name: "Paris Musées",
  kind: "api",
  description: "City of Paris museums, including Palais Galliera",
  envKeys: ["PARIS_MUSEES_TOKEN"],
  search: (q, page) => searchParisMusees(q, page, false),
};
