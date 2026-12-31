# Hangul Quest (1,000 Everyday Korean Words)

A mobile-first Korean learning web app designed for iPhone Home Screen installation via GitHub Pages.

## Project Structure

```
.
├── index.html          # Main app shell
├── styles.css          # iOS-friendly mobile styling
├── app.js              # Game engine & Korean conjugator
├── manifest.json       # Home Screen web app manifest
├── icon-180.png        # iPhone Home Screen icon
├── icon-512.png        # High-res app icon
├── .nojekyll           # Fast GitHub Pages deployment
└── vocab/
    ├── nouns.json      # 500 everyday Korean nouns
    ├── verbs.json      # 300 everyday Korean verbs
    └── adjectives.json # 200 everyday Korean adjectives
```

## How to Edit Vocabulary Later on GitHub

Open `vocab/nouns.json`, `vocab/verbs.json`, or `vocab/adjectives.json` directly in GitHub and click the pencil (Edit) icon.

Minimum required fields when adding a new word:

```json
{
  "ko": "수영장",
  "en": "swimming pool"
}
```

For irregular verbs or adjectives, you can optionally add `"irr"` (`"b"`, `"b_o"`, `"d"`, `"s"`, `"h"`, `"reu"`, `"eu"`, or `"hada"`):

```json
{
  "ko": "어렵다",
  "en": "to be difficult",
  "irr": "b"
}
```

Romanization, usage notes, `-아/어요` and `-(스)ㅂ니다/까?` conjugations, and example sentences are automatically generated if omitted.
