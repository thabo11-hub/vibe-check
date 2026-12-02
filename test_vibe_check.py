"""Self-check with fake data, no network: python3 test_vibe_check.py"""
import json, os, tempfile, zipfile
from pathlib import Path
import vibe_check as u

tmp = Path(tempfile.mkdtemp())

# Instagram: new-style JSON zip (followers split in two files, following uses title + /_u/ links)
z = tmp / "export.zip"
d = "connections/followers_and_following/"
with zipfile.ZipFile(z, "w") as f:
    f.writestr(d + "followers_1.json", json.dumps([
        {"title": "", "string_list_data": [{"href": "https://www.instagram.com/amy", "value": "amy", "timestamp": 1}]}]))
    f.writestr(d + "followers_2.json", '[{"string_list_data":[{"href":"https:\\/\\/www.instagram.com\\/bob","value":"bob"}]}]')
    f.writestr(d + "following.json", json.dumps({"relationships_following": [
        {"title": n, "string_list_data": [{"href": f"https://www.instagram.com/_u/{n}", "timestamp": 1}]}
        for n in ["amy", "bob", "cara", "dan.k_1"]]}))
    f.writestr(d + "following_hashtags.json", json.dumps({"x": [{"string_list_data": [{"value": "zed"}]}]}))
followers, following = u.load_export(z)
assert followers == {"amy", "bob"}, followers
assert u.not_following_back(following, followers, set()) == ["cara", "dan.k_1"]
assert u.not_following_back(following, followers, {"cara"}) == ["dan.k_1"]

# Instagram: HTML-format export in an unzipped folder
h = tmp / "html_export"
(h / d).mkdir(parents=True)
(h / d / "followers_1.html").write_text('<a target="_blank" href="https://www.instagram.com/amy">amy</a>')
(h / d / "following.html").write_text('<a href="https://www.instagram.com/_u/amy">amy</a><a href="https://www.instagram.com/_u/eve">eve</a>')
followers, following = u.load_export(h)
assert u.not_following_back(following, followers, set()) == ["eve"]

# GitHub: fake API with pagination, keep list honoured, only non-followers deleted
calls = []
fake = {"/user/following": [{"login": f"user{i}"} for i in range(150)] + [{"login": "Keeper"}],
        "/user/followers": [{"login": f"user{i}"} for i in range(100)]}

def gh(method, path, token):
    calls.append((method, path))
    if path == "/user":
        return {"login": "me"}
    if method in ("DELETE", "PUT"):
        return None
    base, q = path.split("?")
    page = int(q.split("&page=")[1])
    return fake[base][(page - 1) * 100: page * 100]

u.gh, u.time.sleep = gh, lambda s: None
u.KEEP_FILE = tmp / "keep.txt"
u.KEEP_FILE.write_text("# never unfollow\n@keeper\n")
os.environ["GITHUB_TOKEN"] = "fake"
u.github(apply=False)
assert not any(m == "DELETE" for m, _ in calls)
u.github(apply=True)
deleted = {p.rsplit("/", 1)[1] for m, p in calls if m == "DELETE"}
assert deleted == {f"user{i}" for i in range(100, 150)}, sorted(deleted)

# GitHub follow-back: follows people who follow you but you don't follow
fake["/user/followers"] = fake["/user/followers"] + [{"login": "fan1"}, {"login": "Fan2"}]
calls.clear()
u.github(apply=True, follow_back=True)
assert {p.rsplit("/", 1)[1] for m, p in calls if m == "PUT"} == {"fan1", "Fan2"}
assert not any(m == "DELETE" for m, _ in calls)
print("all checks passed")
