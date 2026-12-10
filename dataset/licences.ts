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
  vogue: { trainable: "no", licence: "All rights reserved", note: "Runway photos belong to Condé Nast and photographers." },
  archivepdf: { trainable: "no", licence: "All rights reserved", note: "Magazine scans are copyrighted." },
  googlearts: { trainable: "no", licence: "Per partner museum", note: "Images belong to each partner; not cleared for training." },
  tagwalk: { trainable: "no", licence: "All rights reserved", note: "Runway photos are copyrighted." },
  lookbook: { trainable: "no", licence: "All rights reserved", note: "User photos are copyrighted." },
  sparc: { trainable: "no", licence: "All rights reserved", note: "Not reviewed for training." },
};

/** True when an image's own licence label or rights URL says it is free of copyright. */
export function isOpenLicence(licence: string | undefined): boolean {
  if (!licence) return false;
  return /\bcc0\b|public ?domain|publicdomain\/(zero|mark)|rightsstatements\.org\/vocab\/NoC-US/i.test(licence);
}

/**
 * The source's policy, refined by the image's own licence when the source reports one:
 * a "review" source's image is trainable when its own licence is CC0 / public domain.
 * A "yes" source's image goes back to "review" when its own licence says it is in copyright.
 * A "no" source stays "no" whatever the image says.
 */
export function licenceForImage(sourceId: string, imageLicence?: string): LicencePolicy {
  const pol = licenceFor(sourceId);
  if (!imageLicence) return pol;
  if (pol.trainable === "review" && isOpenLicence(imageLicence)) return { ...pol, trainable: "yes", licence: imageLicence };
  // A normally open source that marks this image as in copyright goes back to review
  if (pol.trainable === "yes" && /©|rights reserved|\/InC|non-?commercial|\bby-nc/i.test(imageLicence))
    return { ...pol, trainable: "review", licence: imageLicence };
  return { ...pol, licence: imageLicence };
}

/** Anything not listed is treated as "no" until someone checks it. */
export function licenceFor(sourceId: string): LicencePolicy {
  return LICENCES[sourceId] ?? { trainable: "no", licence: "Unknown", note: "Not reviewed yet." };
}
