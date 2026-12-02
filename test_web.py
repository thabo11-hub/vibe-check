"""Browser check of the web app with GitHub mocked, no real accounts:
   pip install playwright && playwright install chromium && python3 test_web.py"""
import functools, http.server, io, json, threading, zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

WEB = Path(__file__).with_name("web")
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(WEB)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{srv.server_port}/"

following = [{"login": f"dev{i}", "avatar_url": f"https://avatars.githubusercontent.com/u/{i}?v=4"} for i in range(130)]
followers = following[:100] + [{"login": f"fan{i}", "avatar_url": "https://avatars.githubusercontent.com/u/9"} for i in range(5)]
deleted, followed = [], []

def github(route):
    req = route.request
    cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Accept",
            "Access-Control-Allow-Methods": "GET, DELETE, PUT"}
    if req.method == "OPTIONS":
        return route.fulfill(status=204, headers=cors)
    if req.headers.get("authorization") != "Bearer good-token":
        return route.fulfill(status=401, headers=cors, body="{}")
    path = req.url.split("api.github.com")[1]
    if req.method in ("DELETE", "PUT"):
        (deleted if req.method == "DELETE" else followed).append(path.rsplit("/", 1)[1])
        return route.fulfill(status=204, headers=cors)
    if path == "/user":
        return route.fulfill(headers=cors, json={"login": "thabo"})
    base, q = path.split("?")
    page = int(q.split("&page=")[1])
    data = {"/user/following": following, "/user/followers": followers}[base]
    route.fulfill(headers=cors, json=data[(page - 1) * 100: page * 100])

buf = io.BytesIO()
with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
    d = "connections/followers_and_following/"
    z.writestr(d + "followers_1.json", json.dumps([{"string_list_data": [{"href": f"https://www.instagram.com/{n}", "value": n}]} for n in ["amy", "zed"]]))
    z.writestr(d + "following.json", json.dumps({"relationships_following": [
        {"title": n, "string_list_data": [{"href": f"https://www.instagram.com/_u/{n}"}]} for n in ["amy", "bo.b", "cara_1"]]}))
    z.writestr("media/photo.jpg", b"\xff" * 5000)

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 390, "height": 900})
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.route("https://api.github.com/**", github)
    pg.route("https://avatars.githubusercontent.com/**", lambda r: r.fulfill(status=404))
    pg.goto(url)

    pg.fill("#token", "bad")
    pg.click("text=Check vibes")
    pg.wait_for_selector(".msg.err")
    assert "rejected" in pg.text_content("#ghMsg")

    pg.click("#toggle")
    assert pg.get_attribute("#token", "type") == "text"
    pg.fill("#token", "good-token")
    pg.click("text=Check vibes")
    pg.wait_for_selector("#ghList li")
    assert pg.locator("#ghList li").count() == 30
    assert pg.text_content("#ghAct") == "Unfollow selected (30)"
    pg.locator("#ghList li", has_text="dev100").locator(".keep").click()   # keep one
    pg.locator("#ghList li", has_text="dev101").locator("input").uncheck()  # skip one
    assert pg.text_content("#ghAct") == "Unfollow selected (28)"
    pg.click("#ghAct")
    pg.click("#ghYes")
    pg.wait_for_function("document.querySelector('#ghMsg').textContent.startsWith('Unfollowed 28 of 28')", timeout=60000)
    assert sorted(deleted) == sorted(f"dev{i}" for i in range(102, 130)), deleted
    pg.screenshot(path="/tmp/vibe-github.png", full_page=False)

    pg.click("#ghModes >> text=Follow back")
    assert pg.locator("#ghList li").count() == 5
    pg.locator("#ghList li", has_text="fan0").locator(".keep").click()   # skip a spam bot
    assert pg.text_content("#ghAct") == "Follow back selected (4)"
    pg.click("#ghAct")
    pg.click("#ghYes")
    pg.wait_for_function("document.querySelector('#ghMsg').textContent.startsWith('Followed 4 of 4')", timeout=30000)
    assert sorted(followed) == ["fan1", "fan2", "fan3", "fan4"], followed
    assert "Follow back (1)" in pg.text_content("#ghModes")  # the skipped one is still there
    pg.screenshot(path="/tmp/vibe-follow.png", full_page=False)

    pg.click("#tab-instagram")
    pg.set_input_files("#file", files=[{"name": "instagram-thabo.zip", "mimeType": "application/zip", "buffer": buf.getvalue()}])
    pg.wait_for_selector("#igList li")
    assert pg.locator("#igList a").all_text_contents() == ["@bo.b", "@cara_1"]
    assert "2 left" in pg.text_content("#igMsg")
    pg.click("#igModes >> text=Follow back")
    assert pg.locator("#igList a").all_text_contents() == ["@zed"]
    assert "1 left to follow back" in pg.text_content("#igMsg")
    pg.screenshot(path="/tmp/vibe-instagram.png", full_page=False)
    pg.emulate_media(color_scheme="dark")
    pg.screenshot(path="/tmp/vibe-dark.png", full_page=False)
    assert not errors, errors
    b.close()
print("web checks passed")
