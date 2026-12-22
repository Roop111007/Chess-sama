# Chess-sama

Chess-sama is a browser-based chess training and play project. It combines a local puzzle trainer with Stockfish-powered bot games and online multiplayer.

**Play:** https://playmychess.vercel.app/

## What is included

- **Tactical training:** Puzzle sets organised by difficulty, with progress tracking, hints and local progress storage.
- **Bot games:** Play against configurable Stockfish opponents.
- **Online matches:** Matchmaking and private rooms, with player accounts and usernames.
- **Community puzzles:** Publish and solve puzzles shared by other Chess-sama players.
- **Offline support:** Puzzle data is cached locally for training when a network connection is unavailable.
- **Board preferences:** Multiple board themes, piece styles and gameplay settings.
- **Android build:** The web app can also be packaged for Android. The current APK is distributed through the website's Android app tab.

## Project layout

| Path | Purpose |
| --- | --- |
| `Player_app/player.html` | Main application UI and puzzle/gameplay logic |
| `Player_app/chess-modes.js` | Bot mode, game review and related chess UI |
| `Player_app/puzzles-pack.js` | Puzzle pack bootstrap |
| `Player_app/Data/` | Puzzle data |
| `Player_app/stockfish/` | Stockfish engine assets |
| `Player_app/sw.js` | Service worker and offline caching |
| `supabase/` | Backend configuration and database migrations |

## Run locally

A local HTTP server is required; opening the HTML file directly with `file://` prevents browser workers and data loading from working correctly.

```bash
cd Player_app
python3 -m http.server 8080
```

Then open http://localhost:8080/player.html.

## Backend

Online accounts, matchmaking and community puzzles use Supabase. The browser uses a publishable client key; database access is controlled by Supabase Row Level Security policies. Never put a Supabase service-role key or other server secret in browser code.

## Development notes

The project is actively developed. Test changes on both mobile and desktop, especially chessboard input, promotion, bot turns, online match state and puzzle completion. Report reproducible bugs with the device/browser, steps to reproduce and expected versus actual behaviour.

## Third-party software

See [Player_app/THIRD_PARTY_NOTICES.txt](Player_app/THIRD_PARTY_NOTICES.txt) for third-party notices and licensing information.
