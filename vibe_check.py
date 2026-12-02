#!/usr/bin/env python3
"""vibe-check: if they don't vibe with you (follow you back), unfollow them.

  python3 vibe_check.py github              list them (safe, changes nothing)
  python3 vibe_check.py github --apply      unfollow them
  python3 vibe_check.py github --follow-back [--apply]
                                          list (or follow) people who follow you but you don't follow
  python3 vibe_check.py instagram EXPORT    list them from Instagram's data export (.zip or folder)
                                          and write instagram_nonfollowers.html to tap through
  python3 vibe_check.py instagram EXPORT --follow-back   same, for followers you don't follow back

Usernames in keep.txt (one per line, either platform) are never unfollowed.
GitHub needs GITHUB_TOKEN set: classic token with user:follow, or fine-grained with
the "Followers" user permission set to read and write.
"""
import argparse, json, os, re, sys, time, urllib.error, urllib.request, zipfile
from pathlib import Path

KEEP_FILE = Path(__file__).with_name("keep.txt")


def keep_list():
    if not KEEP_FILE.exists():
        return set()
    return {l.strip().lstrip("@").lower() for l in KEEP_FILE.read_text().splitlines()
            if l.strip() and not l.startswith("#")}


def not_following_back(following, followers, keep):
    return sorted((u for u in following - followers if u.lower() not in keep), key=str.lower)


# ---------- GitHub ----------

def gh(method, path, token):
    data = b"" if method == "PUT" else None  # PUT needs Content-Length: 0
    req = urllib.request.Request("https://api.github.com" + path, data=data, method=method, headers={
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "vibe-check",
    })
    with urllib.request.urlopen(req, timeout=30) as r:
        body = r.read()
        return json.loads(body) if body else None


def all_logins(path, token):
    logins, page = set(), 1
    while True:
        batch = gh("GET", f"{path}?per_page=100&page={page}", token)
        logins |= {u["login"] for u in batch}
        if len(batch) < 100:
            return logins
        page += 1


def github(apply, follow_back=False):
    token = os.environ.get("GITHUB_TOKEN") or sys.exit("Set GITHUB_TOKEN first (see README).")
    try:
        me = gh("GET", "/user", token)["login"]
        following = all_logins("/user/following", token)
        followers = all_logins("/user/followers", token)
    except urllib.error.HTTPError as e:
        sys.exit(f"GitHub refused ({e.code}): {e.read().decode(errors='replace')[:200]}\n"
                 "401 = bad/expired token, 403 = token lacks the Followers permission or you hit a rate limit.")

    if follow_back:
        targets = sorted(followers - following, key=str.lower)
        what, method, verb = "you don't follow back", "PUT", "follow"
    else:
        targets = not_following_back(following, followers, keep_list())
        what, method, verb = "not following back", "DELETE", "unfollow"
    print(f"@{me}: following {len(following)}, followers {len(followers)}, {what} {len(targets)}")
    for u in targets:
        print(f"  https://github.com/{u}")
    if not apply:
        print(f"\nNothing changed. Run again with --apply to {verb} these.")
        return

    done = 0
    for u in targets:
        try:
            gh(method, f"/user/following/{u}", token)
            done += 1
            print(f"{verb}ed {u}")
        except urllib.error.HTTPError as e:
            print(f"could not {verb} {u}: HTTP {e.code}")
            if e.code != 404:  # 404 = account gone; anything else (403/429) means stop and retry later
                print("Stopping. Run it again later; it picks up where it left off.")
                break
        time.sleep(1)  # GitHub asks for >=1s between write requests to avoid secondary rate limits
    print(f"\n{verb.capitalize()}ed {done} of {len(targets)}.")


# ---------- Instagram ----------
# Instagram has no unfollow API and bans automated logins, so this only reads your own export.

FOLLOWERS = re.compile(r"(^|/)followers(_\d+)?\.(json|html)$")
FOLLOWING = re.compile(r"(^|/)following\.(json|html)$")
# Every entry links to the profile (JSON and HTML, old and new layouts); old JSON also has "value".
NAME = re.compile(r'instagram\.com/(?:_u/)?([A-Za-z0-9._]+)|"value": "([A-Za-z0-9._]+)"')


def usernames(text, is_json):
    if is_json:
        text = json.dumps(json.loads(text))  # normalises escaped "\/" so the pattern matches
    return {(a or b).lower() for a, b in NAME.findall(text)}


def load_export(path):
    p = Path(path)
    if p.is_dir():
        items = [(f.as_posix(), f.read_bytes) for f in p.rglob("*") if f.is_file()]
    else:
        z = zipfile.ZipFile(p)
        items = [(n, lambda n=n: z.read(n)) for n in z.namelist()]
    followers, following, found = set(), set(), set()
    for name, read in items:
        kind = "followers" if FOLLOWERS.search(name) else "following" if FOLLOWING.search(name) else None
        if kind:
            found.add(kind)
            (followers if kind == "followers" else following).update(
                usernames(read().decode("utf-8", "replace"), name.endswith(".json")))
    if found != {"followers", "following"}:
        sys.exit("Couldn't find followers_1 and following files in that export. "
                 "Request it with 'Followers and following' ticked (see README).")
    return followers, following


def page(names, follow_back=False):
    rows = "".join(f'<li><a href="https://www.instagram.com/{n}/">@{n}</a></li>' for n in names)
    return ('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
            '<title>Not following back</title><style>body{font:17px/1.5 system-ui;margin:24px;max-width:640px}'
            'li{padding:8px 0}a{color:#0a66c2}a:visited{color:#999}</style>'
            + (f'<h1>{len(names)} follow you, you don\'t follow them</h1>' if follow_back else f'<h1>{len(names)} don\'t follow you back</h1>')
            + f'<p>Tap one, {"follow" if follow_back else "unfollow"} in Instagram, come back. Tapped ones turn grey. '
            'Do a handful at a time, spread over days, or Instagram may block the action.</p>'
            f'<ol>{rows}</ol>')


def instagram(export, follow_back=False):
    followers, following = load_export(export)
    targets = sorted(followers - following) if follow_back else not_following_back(following, followers, keep_list())
    what = "you don't follow back" if follow_back else "not following back"
    print(f"following {len(following)}, followers {len(followers)}, {what} {len(targets)}")
    for u in targets:
        print(f"  https://www.instagram.com/{u}/")
    out = Path("instagram_followback.html" if follow_back else "instagram_nonfollowers.html")
    out.write_text(page(targets, follow_back), encoding="utf-8")
    print(f"\nOpen {out.resolve()} on your phone and tap through.")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    g = sub.add_parser("github")
    g.add_argument("--apply", action="store_true", help="actually do it (default: just list)")
    g.add_argument("--follow-back", action="store_true", help="follow back people who follow you, instead of unfollowing")
    i = sub.add_parser("instagram")
    i.add_argument("export", help="Instagram data export .zip or unzipped folder")
    i.add_argument("--follow-back", action="store_true", help="list followers you don't follow back")
    a = p.parse_args()
    github(a.apply, a.follow_back) if a.cmd == "github" else instagram(a.export, a.follow_back)


if __name__ == "__main__":
    main()
