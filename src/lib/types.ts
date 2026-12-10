/** A photo saved to the library. Projects place library photos on their canvas. */
export type LibraryPhoto = {
  id: string;
  /** Data URL of the (downscaled) image */
  src: string;
  width: number;
  height: number;
  /** Hex colours extracted from the image, most dominant first */
  palette: string[];
  colorTags: string[];
  styleTags: string[];
  note?: string;
  sourceUrl?: string;
  credit?: string;
  savedAt: number;
};

/** A photo placed on a project canvas */
export type CanvasItem = {
  id: string;
  photoId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
};

export type Project = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  items: CanvasItem[];
  /** Last camera position so the canvas reopens where you left it */
  view?: { x: number; y: number; zoom: number };
};

export const STYLE_SUGGESTIONS = [
  "minimalist",
  "streetwear",
  "vintage",
  "y2k",
  "boho",
  "tailoring",
  "avant-garde",
  "sporty",
  "preppy",
  "grunge",
  "romantic",
  "workwear",
];
