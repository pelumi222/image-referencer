/** Search terms the collector runs through every source, and the words used for first-pass labels. */

export const GARMENTS = [
  "dress", "gown", "evening dress", "day dress", "wedding dress", "coat", "jacket", "suit", "waistcoat",
  "skirt", "bodice", "corset", "blouse", "shirt", "trousers", "cape", "cloak", "kimono", "robe",
  "mantle", "shawl", "hat", "bonnet", "shoes", "boots", "handbag", "fan", "gloves", "jewellery",
  "petticoat", "crinoline", "bustle", "uniform", "swimsuit", "lingerie", "knitwear", "sweater",
];

export const FABRICS = [
  "silk", "satin", "velvet", "lace", "wool", "cotton", "linen", "chiffon", "taffeta", "brocade",
  "tulle", "organza", "leather", "fur", "denim", "tweed", "jersey", "embroidered", "beaded", "printed",
];

export const ERAS = [
  "18th century", "1800s", "1820s", "1850s", "1870s", "1890s", "1900s", "1910s", "1920s", "1930s",
  "1940s", "1950s", "1960s", "1970s", "1980s", "1990s", "2000s",
];

export const DESIGNERS = [
  "Worth", "Poiret", "Chanel", "Vionnet", "Schiaparelli", "Balenciaga", "Dior", "Givenchy", "Balmain",
  "Fortuny", "Lanvin", "Mainbocher", "Charles James", "Yves Saint Laurent", "Courrèges", "Pierre Cardin",
  "Mary Quant", "Halston", "Rei Kawakubo", "Yohji Yamamoto", "Issey Miyake", "Vivienne Westwood",
  "Alexander McQueen", "Jean Paul Gaultier", "Thierry Mugler", "Azzedine Alaïa", "Martin Margiela",
];

/** Every query, garment-first so early runs already cover the basics. */
export function allQueries(): string[] {
  return [...new Set([...GARMENTS, ...FABRICS.map((f) => `${f} dress`), ...ERAS.map((e) => `${e} fashion`), ...DESIGNERS])];
}

/** First-pass labels from an image's title and credit. Humans correct these later (see labels.ts). */
export function autoLabels(text: string): { garments: string[]; fabrics: string[]; designers: string[]; year?: number; era?: string } {
  const t = text.toLowerCase();
  const has = (w: string) => new RegExp(`\\b${w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?\\b`).test(t);
  const garments = GARMENTS.filter(has);
  const fabrics = FABRICS.filter(has);
  const designers = DESIGNERS.filter(has);
  const year = Number(t.match(/\b(1[5-9]\d\d|20[0-2]\d)\b/)?.[1]) || undefined;
  const century = t.match(/\b(1[5-9]|20)th century\b/)?.[0];
  const era = year ? `${Math.floor(year / 10) * 10}s` : century;
  return { garments, fabrics, designers, year, era };
}
