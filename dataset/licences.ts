/**
 * Can we train our own model on a source's images?
 *
 *  yes    – public domain / CC0, or our own. Downloaded into the training set.
 *  review – rights differ per image or the terms are unclear. Kept only with --include-review,
 *           and marked so they can be dropped before any model is trained or sold.
 *  no     – copyrighted, non-commercial or paid. Never downloaded for training
 *           (these can still appear in the app's search, linking back to the source).
 *
 * Conservative on purpose: owning the model only has value if we own the right to what it learned from.
 * Change a line here only after checking the source's current terms.
 */
export type Trainable = "yes" | "review" | "no";

export type LicencePolicy = { trainable: Trainable; licence: string; note: string };

export const LICENCES: Record<string, LicencePolicy> = {
  met: {
    trainable: "yes",
    licence: "CC0 (Met Open Access)",
    note: "The Met API only returns images for its public-domain Open Access objects.",
  },
  rijksmuseum: {
    trainable: "yes",
    licence: "Public domain (Rijksmuseum open images)",
    note: "Rijksmuseum releases its collection images without copyright.",
  },
  parismusees: {
    trainable: "review",
    licence: "Paris Musées Open Content (CC0) for many items",
    note: "Only works out of copyright are CC0; check per item.",
  },
  europeana: {
    trainable: "review",
    licence: "Per item (Europeana rights statement)",
    note: "Each item carries its own rights statement; only CC0 / public-domain items are safe.",
  },
  momu: { trainable: "review", licence: "Per item (via Europeana)", note: "Rights vary per item." },
  galliera: { trainable: "review", licence: "Per item (via Europeana)", note: "Rights vary per item." },
  metlibrary: {
    trainable: "review",
    licence: "Mostly public domain fashion plates",
    note: "Plates before 1929 are public domain in the US; confirm per image.",
  },
  smithsonian: {
    trainable: "review",
    licence: "CC0 for Smithsonian Open Access items only",
    note: "Only items marked CC0 are safe.",
  },
  openverse: { trainable: "review", licence: "Per item (Creative Commons)", note: "Only CC0 / PDM items are safe." },
  pixabay: {
    trainable: "review",
    licence: "Pixabay Content Licence",
    note: "Allows commercial use; terms around AI training need checking.",
  },
  unsplash: {
    trainable: "review",
    licence: "Unsplash Licence",
    note: "API terms restrict some uses; check before training.",
  },
  vam: { trainable: "no", licence: "V&A non-commercial", note: "Non-commercial use only." },
  fitmuseum: { trainable: "no", licence: "All rights reserved", note: "Museum at FIT images are copyrighted." },
  kci: { trainable: "no", licence: "All rights reserved", note: "Kyoto Costume Institute images are copyrighted." },
  getty: { trainable: "no", licence: "Getty Images (paid editorial)", note: "Paid licence, no AI training." },
  launchmetrics: { trainable: "no", licence: "Launchmetrics (paid)", note: "Paid licence, no AI training." },
};

/** Anything not listed is treated as "no" until someone checks it. */
export function licenceFor(sourceId: string): LicencePolicy {
  return LICENCES[sourceId] ?? { trainable: "no", licence: "Unknown", note: "Not reviewed yet." };
}
