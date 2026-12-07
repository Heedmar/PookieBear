# Watch·Next

Our shared watchlist: add something, let the reel pick for us, rate it once we've watched it.

**Live:** https://heedmar.github.io/PookieBear/
**Try it with sample data (never touches the real list):** https://heedmar.github.io/PookieBear/?demo

## Screens

- **Add**: search any movie or show (TMDB). Picking a result fills in the poster, type and genre. Delete a row and you get 5 seconds to undo.
- **Pick**: tap *Pick for us* and the poster reel spins and lands on tonight's pick, which prints as a ticket. Rate it 1–5 stars, then *Mark watched*. You can also tap any poster to pick it yourself.
- **Discover**: new releases by genre; **+** adds to the queue (titles already on the list show a check).
- **Watched**: everything we've watched, with our ratings and stats.

## How it's built

No build step: just `index.html`, `style.css` and `app.js`, hosted on GitHub Pages.

- **Data**: Supabase table `watchlist` (`id`, `title`, `type` Movie/Show, `genre`, `status` queued/watched, `rating`, `poster_url`, `created_at`).
- **Posters and search**: TMDB API.
- **Motion**: GSAP (ScrollTrigger, SplitText, Flip) and Lenis smooth scrolling, loaded from CDNs. Respects the phone's "reduce motion" setting.
- **Installable**: `manifest.json` and icons, so it can be added to the home screen.

## Sign-in and privacy

The list is private: you sign in with an email and password, and the database only lets two allowed accounts read or change it.

- Accounts are created by hand in Supabase (**Authentication → Users → Add user**). Sign-ups are switched off, so nobody else can make one.
- [`supabase/lock-down.sql`](supabase/lock-down.sql) sets the database rules. Put your real emails into it in the Supabase SQL editor only; they never go in this repo.
- Each phone remembers its sign-in. Tap your initial in the top-right corner to sign out.
- `?demo` still skips sign-in and uses sample data. `?demo&signin` previews the sign-in screen (password `demo`).

## Live sync between phones

The app refreshes whenever you open it or switch tabs. For instant updates (her change shows up on your phone without touching anything), turn on Realtime for the table:
Supabase dashboard → **Database → Publications → supabase_realtime** → enable the `watchlist` table.
