# bari-feed

Builds the feed for Chirkut, a calm news and reading tab in a private family app.
Every 2 hours a GitHub Action reads the sources in `sources.json`, filters them and
publishes the result to the [`feed`](../../tree/feed) branch. No family data is ever stored here.

| File on the `feed` branch | What it is |
|---|---|
| `feed.json` | Everything that passed the filters |
| `feed-kids.json` | Only `kidSafe` sources, with an extra word filter |
| `dropped.json` | What was dropped, and which rule did it |
| `status.json` | Which sources worked |

Only headlines, a short excerpt and a link are kept. Articles stay on the publisher's site.

## Add a source
Add a line to `sources` in `sources.json`:
- `type`: `news`, `longread`, `photo`, `kids`, `comic`, `satire`, `mastodon` or `bluesky`.
  Long reads, photos and kids' items stay for 30 days, the rest for 7.
- `kidSafe`: `true` only if you have read the feed and trust it for children.
  Social, satire and adult-only categories can never be `kidSafe`; the build refuses them.

## Add a category
Add `{"id": "...", "label": "..."}` to `categories`, then use its id in a source.
`"adultOnly": true` keeps the category away from children.

## Tune the filters
Read `dropped.json`, then edit the word lists in `src/filters.mjs`.

## Run it yourself
Needs Node 20 or newer: `npm ci`, `npm test`, then `npm run build` (writes to `out/`).

The AI rule only catches content that is labelled or credited as AI. It cannot detect unlabelled AI content.
