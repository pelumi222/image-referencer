# Image Referencer

A visual search engine for fashion mood boards.

- **Discover**: type a keyword ("90s minimalism", "red satin") or upload, drop or paste a photo, and get an endless feed of images in the same mood. Hover a result to **Save** it to your library, add it straight to a project, or find **More like this**.
- **Projects**: each project is an endless white canvas. Drop, paste or upload photos, pull them in from your library, then drag, resize and arrange them. Drag the background to move around; pinch or Ctrl/⌘ + scroll to zoom.
- **Library**: every photo you've saved, filterable by colour and style tags, with a download button on each photo (or select several and download them together).

## How search works

- **Keyword search** queries [Pexels](https://www.pexels.com/api/) (with `PEXELS_API_KEY`) or falls back to [Openverse](https://openverse.org) (no key). Each search fans out into a few related queries and pages through them as you scroll, so you get hundreds of results.
- **Search by image** sends the photo to Claude (`claude-opus-5-5`), which describes the mood and writes 6 to 8 varied search queries. Those queries drive the same feed. Without an Anthropic key, it falls back to searching by the photo's dominant colours.
- Saved photos are stored in your browser (IndexedDB). There are no accounts yet.

## Getting started

```bash
npm install
cp .env.example .env.local   # then add your keys
npm run dev
```

Open http://localhost:3000.

## Connect Pinterest

The **Pinterest** tab uses the official Pinterest API (v5) with Pinterest sign-in (OAuth). Once someone connects their account they can:

- browse all their boards (including secret ones) and pins,
- search their own pins by keyword (these also show up at the top of Discover results),
- save single pins, or a whole board at once, to their library and a project.

From the library, **Save to Pinterest** opens Pinterest's own Save button so the user picks a board on pinterest.com. The app never posts through the API: Pinterest only allows API pin creation for content the user made themselves.

Tokens are kept in an encrypted, httpOnly cookie in the user's own browser (there are no accounts here), and refreshed automatically.

**Searching all of Pinterest** (`PINTEREST_PARTNER_SEARCH=on`) uses `/v5/search/partner/pins`, a closed beta that returns only the top results. Leave it off unless Pinterest has approved the app for it. Pinterest has no public visual search API, and scraping is against its terms, so the app doesn't do either.

### Setup

1. Go to https://developers.pinterest.com/apps/ and create an app (name: Image Referencer).
2. In the app's settings, add the redirect URI `https://image-referencer.vercel.app/api/pinterest/callback`.
3. Copy the **App ID** and **App secret key** into Vercel (Project → Settings → Environment Variables) as `PINTEREST_APP_ID` and `PINTEREST_APP_SECRET`, then redeploy.

New apps start on **Trial access**, which is enough to connect your own account. To let anyone connect, request **Standard access** from the app card on that page (Pinterest asks for a short screen recording of the sign-in flow).

Heads-up: apps registered after 14 September 2026 can get a `PINNER_DATA_ACCESS_DENIED` error when reading boards of **personal** Pinterest accounts. Business accounts (free to switch to in Pinterest settings) work. The app shows a plain message explaining this if it happens.

## Stack

Next.js (App Router) + TypeScript + Tailwind CSS. API routes in `src/app/api/`:

| Route | What it does |
|---|---|
| `GET /api/search?q=&page=` | Keyword image search (Pexels or Openverse) |
| `POST /api/analyze` | Reads the mood of an image and returns search queries and tags |
| `GET /api/image?url=` | Fetches a remote image server-side so it can be saved, colour-analysed and downloaded |

## Roadmap ideas

- Accounts and cloud sync (e.g. Supabase) so libraries and projects follow you across devices
- Share links for projects
- True visual similarity (CLIP embeddings) on top of the keyword-driven feed
- More sources (Unsplash, Pinterest boards you own, runway archives)

## Hosting

The app is deployed on Vercel from the `main` branch: every push to `main` redeploys it. Add `PEXELS_API_KEY` and `ANTHROPIC_API_KEY` under the Vercel project's **Settings → Environment Variables**, then redeploy.
