# Fashion training dataset

This folder builds Image Referencer's own fashion image archive. It is the training data for the in-house fashion model. It reuses the app's approved sources (`src/lib/sources`) and saves the images to your own disk, not to the cloud or to git.

## What it does

1. Runs a list of fashion search terms (garments, fabrics, decades, designers: see `vocab.ts`) through each source.
2. Keeps only sources we are allowed to train on (`licences.ts`). Public-domain museums such as The Met and Rijksmuseum are in by default. Sources whose rights vary per image are added only with `--include-review`, and copyrighted or paid sources are never downloaded.
3. Cleans each image. It drops images that fail to download or are smaller than 256 px. It drops exact copies (same file) and look-alikes (the same picture resized or re-saved). The rest are saved as JPEGs no larger than 1024 px.
4. Writes one line per image to `manifest.jsonl` with its source, page link, licence, whether it can be trained on, title, credit and first-pass labels (garment, fabric, designer, decade).

## Run it

```bash
npm install
npm run dataset:selftest                     # checks the cleaning works, no internet needed
npm run dataset:collect -- --limit 500       # adds up to 500 new images to dataset/data
npm run dataset:report                       # counts by source, licence, era, garment
npm run dataset:report -- --labels           # adds new images to dataset/data/labels.csv; your edits are kept
```

Useful options for `dataset:collect`: `--out /Volumes/MyDrive/fashion-dataset` to store the set on an external drive, `--sources met,rijksmuseum`, `--pages 5`, `--queries "bias cut,tailoring"`, and `--include-review`.

You can stop it at any time and run it again: images already in the manifest are skipped. Run one collector per dataset folder at a time. Source keys are read from `.env.local`, the same file the app uses.

## Disk space

About 150 KB per image, so 100,000 images take about 15 GB and 1 million take about 150 GB. Use an external drive beyond about 100,000.
