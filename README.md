# Watch·Next

Our shared watchlist: add something, let the reel pick for us, rate it once we've watched it.

**Live:** https://heedmar.github.io/PookieBear/
**Try it with sample data (never touches the real list):** https://heedmar.github.io/PookieBear/?demo

## Screens

The dock at the bottom has four screens: **Queue · Tonight · Swipe · Watched**.

- **Queue**: holographic posters that shimmer as you move the mouse (or tilt your phone, once you switch that on). Search to add any movie or show (TMDB); Enter adds the top result. Filter by matches or by who added it: a small initial on each poster shows who, and a heart means you both swiped yes. *Browse new releases* at the bottom shows fresh titles by genre; **+** adds one.
- **Detail page**: tap any poster and it flies open with the backdrop, trailer, where it's streaming and buttons to pick it for tonight, mark it watched, or remove it (with 5 seconds to undo). Pull down or swipe from the left edge to close.
- **Tonight**: tap *Pick for us*. The reel spins behind the curtains, which open on tonight's pick, and it prints as a ticket. You can pick from the whole queue or only your matches. Sound is off by default.
- **Swipe**: this week's trending titles. When you've both said yes, it goes straight into the queue with an "It's a match" moment. Nobody sees the other's no.
- **Watched**: titles waiting on ratings, then everything you've watched with both scores.
- **Blind ratings**: you each rate in secret on your own phone. Once you've both locked in, you flip the cards over to see both scores. The database itself hides the other person's stars until then.
- **Wrapped**: once there are 3+ titles this year, a banner on Watched opens your year as full-screen slides you tap through (or swipe): a film strip, hours of movies, the tougher critic, genre of the year, your #1 and a card to screenshot.
- Tap your name (top right) to change it, turn the tilt shimmer on or off, or sign out.

## How it's built

No build step: just `index.html`, `style.css` and `app.js`, hosted on GitHub Pages.

- **Data**: Supabase table `watchlist` (`id`, `title`, `type` Movie/Show, `genre`, `status` queued/watched, `rating`, `poster_url`, `created_at`, plus `added_by`, `matched`, `tmdb_id`, `watched_on`, `rated_at`). Per-person `ratings` and `swipes` tables are only reachable through the functions in [`supabase/phase-2.sql`](supabase/phase-2.sql).
- **Posters and search**: TMDB API.
- **Motion**: GSAP (ScrollTrigger, SplitText, ScrambleText, Draggable) and Lenis smooth scrolling, loaded from CDNs, plus a small WebGL "silk" background that only moves on the sign-in screen, in Wrapped and briefly after changing screens (to save battery). Respects the phone's "reduce motion" setting.
- **Installable**: `manifest.json` and icons, so it can be added to the home screen.

## Sign-in and privacy

The list is private: you sign in with an email and password, and the database only lets two allowed accounts read or change it.

- Accounts are created by hand in Supabase (**Authentication → Users → Add user**). Sign-ups are switched off, so nobody else can make one.
- [`supabase/lock-down.sql`](supabase/lock-down.sql) sets the database rules. Put your real emails into it in the Supabase SQL editor only; they never go in this repo.
- Each phone remembers its sign-in. Tap your name in the top-right corner to sign out.
- `?demo` still skips sign-in and uses sample data. `?demo&signin` previews the sign-in screen (password `demo`). In the demo, tap the name in the top-right corner to switch between Matt and Shaniah and play both sides of ratings and swipes.

## Live sync between phones

The app refreshes whenever you open it or switch tabs. For instant updates (a change on one phone shows up on the other without touching anything), turn on Realtime for the table:
Supabase dashboard → **Database → Publications → supabase_realtime** → enable the `watchlist` table.
