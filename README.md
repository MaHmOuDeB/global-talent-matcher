# Global Talent Matcher

Ranks AIESEC Global Talent internships against a CV, in the browser. Independent tool, not made by or
affiliated with AIESEC. It only matches: it never applies or writes anything for you.

**Open the app:** https://MaHmOuDeB.github.io/global-talent-matcher/

- Works in any modern browser on Windows, macOS, Linux, ChromeOS and phones. No account, no install.
- Can be installed as an app with its own icon and window. Chrome or Edge (Windows, macOS, Linux, Android):
  press "Install as an app" at the top of the page. Safari on a Mac: File, then "Add to Dock". iPhone or
  iPad: Share, then "Add to Home Screen". The installed app opens offline and updates itself.
- The CV is read inside the browser and is not uploaded anywhere by the app.
- Optional second opinion from any AI chat (ChatGPT, Gemini, Copilot, Claude) by copy and paste.
- An offline copy (one file, works without internet) can be downloaded from
  https://MaHmOuDeB.github.io/global-talent-matcher/GlobalTalentMatcher.html

## How the listings stay up to date

A scheduled GitHub Actions workflow (`.github/workflows/update.yml`) runs twice a day (04:23 and 16:47 UTC):

1. `tools/collect_ids.mjs` opens the public AIESEC search page and collects every Global Talent listing id.
2. `tools/fetch_listings.py` reads each public listing page and extracts the fields the app needs.
3. `tools/refresh.sh` checks the result (complete, not suddenly much smaller) and only then replaces
   `app/listings.json`. The day's changes are logged in `data/daily_changes.csv`.
4. The workflow commits the new list and publishes the website.

If a step fails, nothing is published and the previous list stays online; GitHub emails the repository
owner about the failed run. The app shows the date of its list and warns when it is more than 7 days old.

To run an update by hand: Actions tab, "Update listings and publish site", "Run workflow".

## Layout

- `app/` the app: `index.html` (page), `match.js` (scoring and limits), `ai.js` (AI prompt helpers),
  `listings.json` (the daily list).
- `tools/` the update and build scripts. `tools/build_ship.mjs` builds the website and the offline file.
- `tools/vendor/` third-party libraries used by the offline file (pdf.js, Apache-2.0; mammoth, BSD-2-Clause).
