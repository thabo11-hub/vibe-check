# vibe-check

_If they don't vibe with you, unfollow._

Finds accounts you follow that don't follow you back.
- **GitHub:** lists them, then unfollows them when you say so.
- **Instagram:** lists them from Instagram's own data export and makes a page of links for you to tap through. Instagram has no unfollow API, and logging in with a bot breaks its terms and gets accounts blocked.

## Web app
`web/` is the same tool as a website (deployed on Vercel with `web` as the root directory). It runs entirely in the browser:
your GitHub token goes only to api.github.com and is never saved, and your Instagram export never leaves your device.
Strict security headers are in `web/vercel.json`. `python3 test_web.py` checks it in a headless browser with GitHub mocked.

## Command line
Python 3 only, no packages to install. Add anyone you want to keep following to `keep.txt`.

## GitHub

1. Create a token at github.com → Settings → Developer settings → Personal access tokens:
   - **Fine-grained:** Account permissions → **Followers: Read and write**, or
   - **Classic:** tick only the **user:follow** scope.
2. Run it:
   ```bash
   export GITHUB_TOKEN=ghp_xxx
   python3 vibe_check.py github           # lists them, changes nothing
   python3 vibe_check.py github --apply   # unfollows them (1 per second)
   ```
   If GitHub stops it partway (rate limit), run it again later. It carries on from where it stopped.

### Run it from your phone (GitHub Actions)
1. Push this folder to a repo (private is fine).
2. Repo → Settings → Secrets and variables → Actions → New secret: `UNFOLLOW_TOKEN` = your token.
3. Actions → **Vibe check (GitHub)** → Run workflow. Leave "apply" unticked to see the list in the log, then tick it to unfollow.

## Instagram

1. Instagram → Settings → Accounts Centre → Your information and permissions → Download (or Export) your information.
2. Pick your Instagram account → **Some of your information** → tick only **Followers and following** → Download to device.
   Date range **All time**, format **JSON** (HTML works too) → Create files. Instagram emails you when the file is ready.
3. Run it:
   ```bash
   python3 vibe_check.py instagram ~/Downloads/instagram-yourname-2026-12-02.zip
   ```
4. Open `instagram_nonfollowers.html` on your phone. Tap a name, unfollow, then come back. Names you've tapped turn grey.
   Do a handful at a time over a few days. Instagram blocks accounts that unfollow too fast.

The export is a snapshot. To refresh the list, request a new one.

## Check
`python3 test_vibe_check.py` runs with fake data and never touches your accounts.
