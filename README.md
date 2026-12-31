# Hangul & Svenska Quest (1,000 Korean + 1,000 Swedish Words)

A mobile-first bilingual language learning web app designed for iPhone Home Screen installation via GitHub Pages. Switch anytime between **Korean (한국어)** and **Swedish (Svenska)** in the **Profile** tab.

## Project Structure

```
.
├── index.html               # Main app shell
├── styles.css               # iOS-friendly mobile styling
├── app.js                   # Bilingual game engine & grammar trainer
├── manifest.json            # Home Screen web app manifest
├── icon-180.png             # iPhone Home Screen icon
├── icon-512.png             # High-res app icon
├── .nojekyll                # Fast GitHub Pages deployment
└── vocab/
    ├── nouns.json           # 500 Korean nouns
    ├── verbs.json           # 300 Korean verbs
    ├── adjectives.json      # 200 Korean adjectives
    ├── sv-nouns.json        # 500 Swedish nouns
    ├── sv-verbs.json        # 300 Swedish verbs
    └── sv-adjectives.json   # 200 Swedish adjectives
```

## Editing Vocabulary on GitHub

Open any JSON file inside `vocab/` directly on GitHub and click the pencil icon to add, edit, or remove words.
