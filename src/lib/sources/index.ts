import type { SourceDef } from "./types";
import { met, parisMusees, rijksmuseum, smithsonian, vam } from "./museums";
import { europeana, galliera, momuArtsDeco } from "./europeana";
import { getty, launchmetrics, openverse, pixabay, unsplash } from "./photo";
import { fitMuseum, kci, metLibrary } from "./scraped";
import { archivePdf } from "./archivepdf";
import { newsOutlets } from "./news";
import { googleArts, lookbook, sparc, tagwalk, vogueRunway } from "./runway";

/** Every approved source, in the order the feed mixes them. */
export const SOURCES: SourceDef[] = [
  met,
  europeana,
  vam,
  rijksmuseum,
  fitMuseum,
  kci,
  metLibrary,
  archivePdf,
  vogueRunway,
  googleArts,
  newsOutlets,
  galliera,
  momuArtsDeco,
  parisMusees,
  smithsonian,
  pixabay,
  unsplash,
  getty,
  openverse,
  launchmetrics,
  tagwalk,
  lookbook,
  sparc,
];

/** Sources switched off for everyone, from the DISABLED_SOURCES setting (comma separated ids). */
function disabledEverywhere(): Set<string> {
  return new Set(
    (process.env.DISABLED_SOURCES ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

export type SourceStatus = {
  id: string;
  name: string;
  kind: SourceDef["kind"];
  description: string;
  /** true when the source can run (keys present, not blocked, not disabled) */
  ready: boolean;
  /** Why it can't run, in plain words */
  reason?: string;
  missingKeys: string[];
};

export function sourceStatus(s: SourceDef): SourceStatus {
  const missingKeys = (s.envKeys ?? []).filter((k) => !process.env[k]);
  let reason: string | undefined;
  if (disabledEverywhere().has(s.id)) reason = "Switched off in the DISABLED_SOURCES setting.";
  else if (s.blocked && (missingKeys.length || !s.envKeys?.length)) reason = s.blocked;
  else if (missingKeys.length) reason = `Needs ${missingKeys.join(" and ")} in Vercel settings.`;
  return { id: s.id, name: s.name, kind: s.kind, description: s.description, ready: !reason, reason, missingKeys };
}

export function readySources(): SourceDef[] {
  return SOURCES.filter((s) => sourceStatus(s).ready);
}
