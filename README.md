# Hangul & Svenska Quest (Multi-Platform + Cloud Sync)

A responsive Progressive Web App (iPhone, Android, iPad, Mac, Windows) with 1,000 Korean words, 1,000 Swedish words, keyboard shortcuts, offline caching, and Firebase account login (Google + Email/Password).

## Enable Free Cloud Login & Cross-Device Sync (Firebase Spark Plan)

1. Go to [console.firebase.google.com](https://console.firebase.google.com) and create a new project (Spark free tier, no credit card needed).
2. Register a **Web app** (`</>`) inside Project Overview and copy the `firebaseConfig` object into `firebase-config.js` in this repo.
3. Open **Authentication → Sign-in method** and enable both **Email/Password** and **Google**.
4. Open **Authentication → Settings → Authorized domains** and add your GitHub Pages domain (`tfgtedde.github.io`).
5. Open **Firestore Database → Create database** (Production mode) and set **Rules** to:

```text
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}
```
