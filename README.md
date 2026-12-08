# Watch·Next

Our shared watchlist: add something, let the reel pick for us, rate it once we've watched it.

**Live:** https://heedmar.github.io/PookieBear/
**Try it with sample data (never touches the real list):** https://heedmar.github.io/PookieBear/?demo

## Screens

- **Add**: search any movie or show (TMDB). Picking a result fills in the poster, type and genre. Delete a row and you get 5 seconds to undo. A small initial on each poster shows who added it (a heart means you both swiped yes).
- **Pick**: tap *Pick for us* and the poster reel spins and lands on tonight's pick, which prints as a ticket. After watching, tap *We watched it*. You can also tap any poster to pick it yourself.
- **Blind ratings**: you each rate in secret on your own phone. Once you've both locked in, you flip the cards over to see both scores. The database itself hides the other person's stars until then.
- **Discover**: *Swipe together* on this week's trending titles. When you've both said yes, it goes straight into the queue with an "It's a match" moment. Nobody sees the other's no. *Browse* shows new releases by genre; **+** adds to the queue.
- **Watched**: titles waiting on ratings, then everything we've watched with both scores. Tap your initial (top right) to set your name or sign out.
- **Wrapped**: once there are 3+ titles this year, a banner on Watched opens your year: a film strip, hours of movies, the tougher critic, genre of the year, your #1 and a card to screenshot.

## How it's built

No build step: just `index.html`, `style.css` and `app.js`, hosted on GitHub Pages.

- **Data**: Supabase table `watchlist` (`id`, `title`, `type` Movie/Show, `genre`, `status` queued/watched, `rating`, `poster_url`, `created_at`, plus `added_by`, `matched`, `tmdb_id`, `watched_on`, `rated_at`). Per-person `ratings` and `swipes` tables are only reachable through the functions in [`supabase/phase-2.sql`](supabase/phase-2.sql).
- **Posters and search**: TMDB API.
- **Motion**: GSAP (ScrollTrigger, SplitText, Flip) and Lenis smooth scrolling, loaded from CDNs. Respects the phone's "reduce motion" setting.
- **Installable**: `manifest.json` and icons, so it can be added to the home screen.

## Sign-in and privacy

The list is private: you sign in with an email and password, and the database only lets two allowed accounts read or change it.

- Accounts are created by hand in Supabase (**Authentication → Users → Add user**). Sign-ups are switched off, so nobody else can make one.
- [`supabase/lock-down.sql`](supabase/lock-down.sql) sets the database rules. Put your real emails into it in the Supabase SQL editor only; they never go in this repo.
- Each phone remembers its sign-in. Tap your initial in the top-right corner to sign out.
- `?demo` still skips sign-in and uses sample data. `?demo&signin` previews the sign-in screen (password `demo`). In the demo, tap the initial in the top-right corner to switch between Matt and Shaniah and play both sides of ratings and swipes.

## Live sync between phones

The app refreshes whenever you open it or switch tabs. For instant updates (a change on one phone shows up on the other without touching anything), turn on Realtime for the table:
Supabase dashboard → **Database → Publications → supabase_realtime** → enable the `watchlist` table.
