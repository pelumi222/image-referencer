# Image Referencer

A visual search engine for fashion mood boards.

- **Discover**: type a keyword ("90s minimalism", "red satin") or upload, drop or paste a photo, and get an endless feed of images in the same mood. Hover a result to **Save** it to your library, add it straight to a project, or find **More like this**.
- **Projects**: each project is an endless white canvas. Drop, paste or upload photos, pull them in from your library, then drag, resize and arrange them. Drag the background to move around; pinch or Ctrl/⌘ + scroll to zoom.
- **Library**: every photo you've saved, filterable by colour and style tags, with a download button on each photo (or select several and download them together).

## How search works

- **Keyword search** queries [Openverse](https://openverse.org) (openly licensed images, no key needed). New image sources are added only after the project owner approves them. Each search fans out into a few related queries and pages through them as you scroll, so you get hundreds of results.
- **Search by image** sends the photo to Claude (`claude-opus-5-5`), which describes the mood and writes 6 to 8 varied search queries. Those queries drive the same feed. Without an Anthropic key, it falls back to searching by the photo's dominant colours.
- Saved photos are stored in your browser (IndexedDB). There are no accounts yet.

## Getting started

```bash
npm install
cp .env.example .env.local   # then add your keys
npm run dev
```

Open http://localhost:3000.

## Stack

Next.js (App Router) + TypeScript + Tailwind CSS. API routes in `src/app/api/`:

| Route | What it does |
|---|---|
| `GET /api/search?q=&page=` | Keyword image search (Openverse) |
| `POST /api/analyze` | Reads the mood of an image and returns search queries and tags |
| `GET /api/image?url=` | Fetches a remote image server-side so it can be saved, colour-analysed and downloaded |

## Roadmap ideas

- Accounts and cloud sync (e.g. Supabase) so libraries and projects follow you across devices
- Share links for projects
- True visual similarity (CLIP embeddings) on top of the keyword-driven feed
- More sources (Unsplash, Pinterest boards you own, runway archives)

## Hosting

The app is deployed on Vercel from the `main` branch: every push to `main` redeploys it. Add `GEMINI_API_KEY` (image analysis) under the Vercel project's **Settings → Environment Variables**, then redeploy.

