# ليالي المدينة · Layali Al Madina

لعبة مافيا multiplayer بالدارجة المغربية (4–12 لاعب). غرف، أدوار (مافيا/مواطن/طبيب/شرطي + عرّاب وقناص)، ليل/نهار/تصويت، chat، reconnect، أصوات، تثبيت على الهاتف (PWA).

## Run
    npm install
    npm start            # http://localhost:3000
    npm test             # unit tests + full-game simulation with bots

Env: `PORT`, `NIGHT_SECONDS` (45), `DAY_SECONDS` (120), `VOTE_SECONDS` (45), `MIN_PLAYERS` (4).

## Deploy (to test with friends)
See `DEPLOY.md` (Darija): free temporary link via Cloudflare Tunnel, or permanent free hosting on Render (`render.yaml` included). Players can install the game on their phone (PWA).

## Structure
- `server/game.js` pure game logic (no networking)
- `server/index.js` Express + Socket.IO, rate-limit, CSP
- `public/` vanilla JS RTL client (no build step)
- `test/simulate.js` end-to-end bots

## Next
Voice/video (LiveKit), Supabase accounts, Flutter wrapper for Play Store / App Store, more roles.
