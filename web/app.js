{
const $ = id => document.getElementById(id);
const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const store = {
  get(k) { try { return new Set(JSON.parse(localStorage.getItem(k) || '[]')); } catch { return new Set(); } },
  set(k, s) { try { localStorage.setItem(k, JSON.stringify([...s])); } catch {} },
};
// lowercase usernames, both platforms: keep = never unfollow, skip = never follow back
const sets = { keep: store.get('vibe-keep'), skip: store.get('vibe-skip'),
  igUnfollowed: store.get('vibe-ig-done'), igFollowed: store.get('vibe-ig-followed') };
const saveSet = k => store.set({ keep: 'vibe-keep', skip: 'vibe-skip', igUnfollowed: 'vibe-ig-done', igFollowed: 'vibe-ig-followed' }[k], sets[k]);

const MODES = {
  unfollow: { label: 'Unfollow', method: 'DELETE', doing: 'Unfollowing…', done: 'Unfollowed', protect: 'keep', on: 'Kept', off: 'Keep',
    igDone: 'igUnfollowed', igLeft: 'to unfollow. Tap a name, unfollow in Instagram, come back.',
    note: "You'd have to follow them again one by one to undo it.", empty: 'Everyone you follow follows you back. Good vibes.' },
  follow: { label: 'Follow back', method: 'PUT', doing: 'Following…', done: 'Followed', protect: 'skip', on: 'Skipped', off: 'Skip',
    igDone: 'igFollowed', igLeft: 'to follow back. Tap a name, follow in Instagram, come back.',
    note: 'You can unfollow them again here any time.', empty: 'You already follow everyone who follows you.' },
};
const isProtected = (m, name) => sets[MODES[m].protect].has(name.toLowerCase());

function msg(id, text, err = false) { $(id).textContent = text; $(id).classList.toggle('err', err); }

function stats(id, c) {
  $(id).hidden = false;
  $(id).replaceChildren(...[['Following', c.following], ['Followers', c.followers], ['Not vibing', c.unfollow], ["Fans you don't follow", c.follow]]
    .map(([label, n]) => h('div', {}, h('b', { textContent: n.toLocaleString() }), h('span', { textContent: label }))));
}

function modeBar(id, lists, cur, pick) {
  $(id).hidden = false;
  $(id).replaceChildren(...Object.keys(MODES).map(m => {
    const b = h('button', { type: 'button', textContent: `${MODES[m].label} (${lists[m].length})` });
    b.setAttribute('aria-pressed', m === cur);
    b.addEventListener('click', () => pick(m));
    return b;
  }));
}

function protectButton(m, name, onChange) {
  const { protect, on, off } = MODES[m], k = name.toLowerCase();
  const b = h('button', { type: 'button', className: 'keep' });
  const sync = () => { const p = sets[protect].has(k); b.textContent = p ? on : off; b.setAttribute('aria-pressed', p); };
  b.addEventListener('click', () => { sets[protect].has(k) ? sets[protect].delete(k) : sets[protect].add(k); saveSet(protect); sync(); onChange(); });
  sync();
  return b;
}

// ---------- tabs (#github / #instagram) ----------
const panes = ['github', 'instagram'];
function route() {
  const cur = panes.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'github';
  for (const p of panes) { $('tab-' + p).setAttribute('aria-selected', p === cur); $(p).hidden = p !== cur; }
}
for (const p of panes) $('tab-' + p).addEventListener('click', () => { location.hash = p; });
addEventListener('hashchange', route);
route();

// ---------- GitHub ----------
$('toggle').addEventListener('click', e => {
  const t = $('token'), show = t.type === 'password';
  t.type = show ? 'text' : 'password';
  e.currentTarget.textContent = show ? 'Hide' : 'Show';
  e.currentTarget.setAttribute('aria-pressed', show);
});

async function gh(method, path) {
  const r = await fetch('https://api.github.com' + path, {
    method, cache: 'no-store', referrerPolicy: 'no-referrer',
    headers: { Authorization: 'Bearer ' + $('token').value.trim(), Accept: 'application/vnd.github+json' },
  });
  if (r.ok) return r.status === 204 ? null : r.json();
  const err = new Error(
    r.status === 401 ? 'GitHub rejected that token. Check it is pasted fully and not expired.' :
    r.status === 403 || r.status === 429 ? `GitHub said no (${r.status}). The token may be missing the Followers permission, or you hit a rate limit. Wait a minute and try again.` :
    `GitHub error ${r.status}.`);
  err.status = r.status;
  throw err;
}

async function everyone(path) {
  const all = new Map();
  for (let page = 1; ; page++) {
    const batch = await gh('GET', `${path}?per_page=100&page=${page}`);
    for (const u of batch) all.set(u.login, u);
    if (batch.length < 100) return all;
  }
}

const byLogin = (a, b) => a.login.toLowerCase().localeCompare(b.login.toLowerCase());
let ghLists = { unfollow: [], follow: [] }, ghMode = 'unfollow', ghCounts = { following: 0, followers: 0 };
let rows = [], running = false, stopAsked = false;

function updateCount() {
  const n = rows.filter(r => r.cb.checked).length;
  $('ghAct').textContent = running ? 'Stop' : `${MODES[ghMode].label} selected (${n})`;
  $('ghAct').disabled = !running && n === 0;
  $('ghAct').className = $('ghYes').className = 'btn ' + (ghMode === 'follow' ? 'go-blue' : 'danger');
}

function syncRow(r) {
  const p = isProtected(ghMode, r.login);
  r.li.classList.toggle('kept', p);
  r.cb.disabled = p || r.done || running;
  if (p || r.done) r.cb.checked = false;
  updateCount();
}

function renderGitHubTop() {
  stats('ghStats', { ...ghCounts, unfollow: ghLists.unfollow.length, follow: ghLists.follow.length });
  modeBar('ghModes', ghLists, ghMode, m => { if (!running) { ghMode = m; $('ghConfirm').hidden = true; renderGitHub(); } });
}

function renderGitHub(note) {
  const m = MODES[ghMode];
  renderGitHubTop();
  rows = ghLists[ghMode].map(u => {
    const r = { login: u.login, done: false };
    r.cb = h('input', { type: 'checkbox', checked: !isProtected(ghMode, u.login) });
    r.cb.setAttribute('aria-label', `${m.label} ${u.login}`);
    r.cb.addEventListener('change', updateCount);
    r.status = h('span', { className: 'status' });
    const avatar = String(u.avatar_url).startsWith('https://avatars.githubusercontent.com/')
      ? h('img', { src: u.avatar_url + (u.avatar_url.includes('?') ? '&' : '?') + 's=80', alt: '', loading: 'lazy' }) : h('img', { alt: '' });
    r.li = h('li', {}, r.cb, avatar,
      h('a', { href: 'https://github.com/' + encodeURIComponent(u.login), target: '_blank', rel: 'noopener', textContent: u.login }),
      r.status, protectButton(ghMode, u.login, () => syncRow(r)));
    syncRow(r);
    return r;
  });
  $('ghList').replaceChildren(...rows.map(r => r.li));
  $('ghTools').hidden = !rows.length;
  $('ghAll').checked = true;
  msg('ghMsg', note ?? (rows.length ? '' : m.empty));
  updateCount();
}

$('ghForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (running) return;
  $('ghConfirm').hidden = true;
  msg('ghMsg', 'Checking vibes…');
  try {
    const me = await gh('GET', '/user');
    const [following, followers] = await Promise.all([everyone('/user/following'), everyone('/user/followers')]);
    ghCounts = { following: following.size, followers: followers.size };
    ghLists = {
      unfollow: [...following.values()].filter(u => !followers.has(u.login)).sort(byLogin),
      follow: [...followers.values()].filter(u => !following.has(u.login)).sort(byLogin),
    };
    const n = ghLists[ghMode].length;
    renderGitHub(n ? `@${me.login}, ${n} to ${MODES[ghMode].label.toLowerCase()}.` : `@${me.login}. ${MODES[ghMode].empty}`);
  } catch (err) {
    msg('ghMsg', err.message || 'Could not reach GitHub. Check your connection.', true);
  }
});

$('ghAll').addEventListener('change', e => {
  for (const r of rows) if (!r.cb.disabled) r.cb.checked = e.target.checked;
  updateCount();
});

$('ghAct').addEventListener('click', () => {
  if (running) { stopAsked = true; $('ghAct').textContent = 'Stopping…'; return; }
  const n = rows.filter(r => r.cb.checked).length;
  if (!n) return;
  $('ghQ').textContent = `${MODES[ghMode].label} ${n === 1 ? '1 account' : n + ' accounts'}?`;
  $('ghNote').textContent = MODES[ghMode].note;
  $('ghYes').textContent = `Yes, ${MODES[ghMode].label.toLowerCase()}`;
  $('ghConfirm').hidden = false;
  $('ghYes').focus();
});
$('ghNo').addEventListener('click', () => { $('ghConfirm').hidden = true; });

$('ghYes').addEventListener('click', async () => {
  $('ghConfirm').hidden = true;
  const mode = ghMode, m = MODES[mode], queue = rows.filter(r => r.cb.checked);
  running = true; stopAsked = false;
  rows.forEach(syncRow);
  let done = 0, stoppedBy = '';
  for (const r of queue) {
    if (stopAsked) { stoppedBy = 'You stopped it.'; break; }
    r.status.textContent = m.doing;
    msg('ghMsg', `${m.doing.slice(0, -1)} ${done + 1} of ${queue.length}…`);
    try {
      await gh(m.method, '/user/following/' + encodeURIComponent(r.login));
      r.done = true; r.li.classList.add('gone'); r.status.textContent = m.done; done++;
      ghLists[mode] = ghLists[mode].filter(u => u.login !== r.login);
      ghCounts.following += mode === 'follow' ? 1 : -1;
    } catch (err) {
      r.status.textContent = 'Failed';
      if (err.status !== 404) { stoppedBy = (err.message || 'Lost connection.') + ' The rest are still ticked; try again later.'; break; }
    }
    await sleep(1000); // GitHub asks for at least 1s between write requests
  }
  running = false;
  rows.forEach(r => { if (r.status.textContent === m.doing) r.status.textContent = ''; syncRow(r); });
  renderGitHubTop();
  msg('ghMsg', `${m.done} ${done} of ${queue.length}. ${stoppedBy}`.trim(), Boolean(stoppedBy) && !stopAsked);
});

// ---------- Instagram ----------
let igLists = { unfollow: [], follow: [] }, igMode = 'unfollow', igCounts = { following: 0, followers: 0 };

function renderInstagram() {
  const m = MODES[igMode], doneSet = sets[m.igDone], targets = igLists[igMode];
  stats('igStats', { ...igCounts, unfollow: igLists.unfollow.length, follow: igLists.follow.length });
  modeBar('igModes', igLists, igMode, mode => { igMode = mode; renderInstagram(); });
  const left = () => {
    const n = targets.filter(u => !doneSet.has(u) && !isProtected(igMode, u)).length;
    msg('igMsg', !targets.length ? m.empty : n ? `${n} left ${m.igLeft}` : 'All done. Good vibes only.');
  };
  $('igList').replaceChildren(...targets.map(u => {
    const done = h('input', { type: 'checkbox', checked: doneSet.has(u) });
    done.setAttribute('aria-label', 'Done with ' + u);
    const link = h('a', { href: `https://www.instagram.com/${u}/`, target: '_blank', rel: 'noopener', textContent: '@' + u });
    const li = h('li', {}, done, link);
    const sync = () => { li.classList.toggle('gone', done.checked); li.classList.toggle('kept', isProtected(igMode, u)); left(); };
    const mark = on => { done.checked = on; on ? doneSet.add(u) : doneSet.delete(u); saveSet(m.igDone); sync(); };
    done.addEventListener('change', () => mark(done.checked));
    link.addEventListener('click', () => { if (!isProtected(igMode, u)) mark(true); }); // untick if you didn't go through with it
    li.append(protectButton(igMode, u, sync));
    sync();
    return li;
  }));
  left();
}

$('file').addEventListener('change', async e => {
  const files = [...e.target.files];
  if (!files.length) return;
  msg('igMsg', 'Reading your export…');
  try {
    const { followers, following } = await readExport(files);
    igCounts = { following: following.size, followers: followers.size };
    igLists = {
      unfollow: [...following].filter(u => !followers.has(u)).sort(),
      follow: [...followers].filter(u => !following.has(u)).sort(),
    };
    renderInstagram();
  } catch (err) {
    msg('igMsg', err instanceof SyntaxError ? "That file isn't readable JSON. Try the .zip Instagram sent you." : err.message, true);
  }
  e.target.value = '';
});
}
