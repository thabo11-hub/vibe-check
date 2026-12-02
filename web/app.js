{
const $ = id => document.getElementById(id);
const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const store = {
  get(k) { try { return new Set(JSON.parse(localStorage.getItem(k) || '[]')); } catch { return new Set(); } },
  set(k, s) { try { localStorage.setItem(k, JSON.stringify([...s])); } catch {} },
};
const keep = store.get('vibe-keep');       // lowercase usernames you never want unfollowed, both platforms
const igDone = store.get('vibe-ig-done');  // Instagram names you've already dealt with

function msg(id, text, err = false) { $(id).textContent = text; $(id).classList.toggle('err', err); }

function stats(id, following, followers, not) {
  $(id).hidden = false;
  $(id).replaceChildren(...[['Following', following], ['Followers', followers], ['Not vibing', not]]
    .map(([label, n]) => h('div', {}, h('b', { textContent: n.toLocaleString() }), h('span', { textContent: label }))));
}

function keepButton(name, onChange) {
  const b = h('button', { type: 'button', className: 'keep' });
  const sync = () => { const k = keep.has(name.toLowerCase()); b.textContent = k ? 'Kept' : 'Keep'; b.setAttribute('aria-pressed', k); };
  b.addEventListener('click', () => {
    const k = name.toLowerCase();
    keep.has(k) ? keep.delete(k) : keep.add(k);
    store.set('vibe-keep', keep); sync(); onChange();
  });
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

let rows = [], running = false, stopAsked = false;

function updateCount() {
  const n = rows.filter(r => r.cb.checked).length;
  $('ghUnfollow').textContent = running ? 'Stop' : `Unfollow selected (${n})`;
  $('ghUnfollow').disabled = !running && n === 0;
}

function syncRow(r) {
  const kept = keep.has(r.login.toLowerCase());
  r.li.classList.toggle('kept', kept);
  r.cb.disabled = kept || r.done || running;
  if (kept || r.done) r.cb.checked = false;
  updateCount();
}

function renderGitHub(targets) {
  rows = targets.map(u => {
    const r = { login: u.login, done: false };
    r.cb = h('input', { type: 'checkbox', checked: !keep.has(u.login.toLowerCase()) });
    r.cb.setAttribute('aria-label', 'Unfollow ' + u.login);
    r.cb.addEventListener('change', updateCount);
    r.status = h('span', { className: 'status' });
    const avatar = String(u.avatar_url).startsWith('https://avatars.githubusercontent.com/')
      ? h('img', { src: u.avatar_url + (u.avatar_url.includes('?') ? '&' : '?') + 's=80', alt: '', loading: 'lazy' }) : h('img', { alt: '' });
    r.li = h('li', {}, r.cb, avatar,
      h('a', { href: 'https://github.com/' + encodeURIComponent(u.login), target: '_blank', rel: 'noopener', textContent: u.login }),
      r.status, keepButton(u.login, () => syncRow(r)));
    syncRow(r);
    return r;
  });
  $('ghList').replaceChildren(...rows.map(r => r.li));
  $('ghTools').hidden = !rows.length;
  $('ghAll').checked = true;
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
    const targets = [...following.values()].filter(u => !followers.has(u.login))
      .sort((a, b) => a.login.toLowerCase().localeCompare(b.login.toLowerCase()));
    stats('ghStats', following.size, followers.size, targets.length);
    renderGitHub(targets);
    msg('ghMsg', targets.length ? `@${me.login}, these ${targets.length} don't follow you back.` : `@${me.login}, everyone you follow follows you back. Good vibes.`);
  } catch (err) {
    msg('ghMsg', err.message || 'Could not reach GitHub. Check your connection.', true);
  }
});

$('ghAll').addEventListener('change', e => {
  for (const r of rows) if (!r.cb.disabled) r.cb.checked = e.target.checked;
  updateCount();
});

$('ghUnfollow').addEventListener('click', () => {
  if (running) { stopAsked = true; $('ghUnfollow').textContent = 'Stopping…'; return; }
  const n = rows.filter(r => r.cb.checked).length;
  if (!n) return;
  $('ghN').textContent = n === 1 ? '1 account' : `${n} accounts`;
  $('ghConfirm').hidden = false;
  $('ghYes').focus();
});
$('ghNo').addEventListener('click', () => { $('ghConfirm').hidden = true; });

$('ghYes').addEventListener('click', async () => {
  $('ghConfirm').hidden = true;
  const queue = rows.filter(r => r.cb.checked);
  running = true; stopAsked = false;
  rows.forEach(syncRow);
  let done = 0, stoppedBy = '';
  for (const r of queue) {
    if (stopAsked) { stoppedBy = 'You stopped it.'; break; }
    r.status.textContent = 'Unfollowing…';
    msg('ghMsg', `Unfollowing ${done + 1} of ${queue.length}…`);
    try {
      await gh('DELETE', '/user/following/' + encodeURIComponent(r.login));
      r.done = true; r.li.classList.add('gone'); r.status.textContent = 'Unfollowed'; done++;
    } catch (err) {
      r.status.textContent = 'Failed';
      if (err.status !== 404) { stoppedBy = (err.message || 'Lost connection.') + ' The rest are still ticked; press Unfollow again later.'; break; }
    }
    await sleep(1000); // GitHub asks for at least 1s between write requests
  }
  running = false;
  rows.forEach(r => { if (r.status.textContent === 'Unfollowing…') r.status.textContent = ''; syncRow(r); });
  msg('ghMsg', `Unfollowed ${done} of ${queue.length}. ${stoppedBy}`.trim(), Boolean(stoppedBy) && !stopAsked);
});

// ---------- Instagram ----------
function renderInstagram(targets) {
  const left = () => {
    const n = targets.filter(u => !igDone.has(u) && !keep.has(u)).length;
    msg('igMsg', n ? `${n} left to unfollow. Tap a name, unfollow in Instagram, come back.` : 'All done. Good vibes only.');
  };
  $('igList').replaceChildren(...targets.map(u => {
    const done = h('input', { type: 'checkbox', checked: igDone.has(u) });
    done.setAttribute('aria-label', 'Done with ' + u);
    const link = h('a', { href: `https://www.instagram.com/${u}/`, target: '_blank', rel: 'noopener', textContent: '@' + u });
    const li = h('li', {}, done, link);
    const sync = () => { li.classList.toggle('gone', done.checked); li.classList.toggle('kept', keep.has(u)); left(); };
    const mark = on => { done.checked = on; on ? igDone.add(u) : igDone.delete(u); store.set('vibe-ig-done', igDone); sync(); };
    done.addEventListener('change', () => mark(done.checked));
    link.addEventListener('click', () => { if (!keep.has(u)) mark(true); }); // untick if you didn't unfollow
    li.append(keepButton(u, sync));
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
    const targets = [...following].filter(u => !followers.has(u)).sort();
    stats('igStats', following.size, followers.size, targets.length);
    renderInstagram(targets);
  } catch (err) {
    msg('igMsg', err instanceof SyntaxError ? "That file isn't readable JSON. Try the .zip Instagram sent you." : err.message, true);
  }
  e.target.value = '';
});
}
