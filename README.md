# ♞ playmychess (Chess-sama)

A free, offline-ready chess puzzle trainer built for the web.

**Play online:** [https://playmychess.vercel.app/](https://playmychess.vercel.app/)

## Features

- **5 Difficulty Levels:** Progress through puzzles ranging from Easy (below 1200) to Unbeatable (2400+).
- **Built-in Stockfish Engine:** Live evaluation bar and on-demand engine hints powered by Stockfish in the browser.
- **Offline Support:** Downloads and caches puzzle batches locally using IndexedDB so you can keep training without an internet connection.
- **Progress Tracking:** Tracks solved puzzles, current streak, best streak, and accuracy.
- **Customisable Board:** Switch between Classic, Forest, Midnight, and Wood board themes, plus four piece styles.

## Difficulty Tiers

| Level | Rating Range |
| :--- | :--- |
| Easy | Below 1200 |
| Medium | 1200–1599 |
| Hard | 1600–1999 |
| Tough | 2000–2399 |
| Unbeatable | 2400+ |

## Run Locally

Because browsers block puzzle data and Stockfish Web Workers over `file://`, serve the `Player_app` folder using a local server:

```bash
cd Player_app
python3 -m http.server 8080
