export type SearchImage = {
  id: string;
  /** Thumbnail / grid-sized image */
  thumb: string;
  /** Larger image to save to a board */
  full: string;
  width: number;
  height: number;
  alt: string;
  credit: string;
  /** Page where the image came from */
  link: string;
  /** Id of the source it came from (see src/lib/sources) */
  source: string;
};

export type SearchResponse = {
  results: SearchImage[];
  hasMore: boolean;
  /** Results (or the error) per source, for checking which sources work */
  bySource?: Record<string, number | string>;
};

export type ImageAnalysis = {
  /** Short description of the overall mood */
  mood: string;
  /** Several distinct search queries that would find images in this mood */
  queries: string[];
  styleTags: string[];
  colorTags: string[];
};
