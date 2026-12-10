/**
 * What we learn about a reference photo. The analyser behind it is swappable:
 * today it's Claude (src/app/api/analyze), later it can be Image Referencer's own fashion model,
 * as long as it returns this shape.
 */
export type Garment = {
  item: string;
  silhouette: string;
  fabric: string;
  colour: string;
  details: string;
};

export type ImageAnalysis = {
  /** 1. The clothes, most prominent first */
  garments: Garment[];
  /** 2. How the photo is composed */
  composition: { framing: string; angle: string; background: string; summary: string };
  /** 3. The model's pose */
  pose: { body: string; gaze: string; energy: string; summary: string };
  /** 4. The mood of the photo */
  mood: { lighting: string; colourGrade: string; atmosphere: string; feeling: string; summary: string };
  /** 40 search criteria: 10 clothes, 8 pose, 10 composition, 6 light and colour, 6 mood */
  criteria?: { clothes: string[]; pose: string[]; composition: string[]; light: string[]; mood: string[] };
  /** 5. Designers whose work this look resembles, best match first (used to search Vogue Runway) */
  designers: { name: string; reason: string }[];
  /** Search queries built from all of the above, most important first */
  queries: string[];
  styleTags: string[];
  colorTags: string[];
};
