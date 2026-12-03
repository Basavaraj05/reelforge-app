const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(path, { method = 'GET', body, raw } = {}) {
  const res = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (HTTP ${res.status})`);
  return data;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3800);
}

const TARGET_LABELS = { instagram: 'Instagram Reels (via Zernio)', 'youtube-zernio': 'YouTube Shorts (via Zernio)', 'youtube-direct': 'YouTube Shorts (direct YouTube API)' };
const STATUS_LABELS = { queued: 'Queued', running: 'Working', needs_review: 'Needs review', ready: 'Ready', publishing: 'Posting', posted: 'Posted', failed: 'Failed' };
const POSTERS = { facts: 'DID YOU <i>KNOW</i>', story: 'THEN <i>IT</i> HAPPENED', motivation: 'KEEP <i>GOING</i>', promo: 'TRY <i>THIS</i> APP' };

const state = {
  meta: null, jobs: [], active: null, job: null, route: 'create', topics: [], suggesting: false, formError: '', autopilot: null, accounts: null,
  postTargets: ['instagram'],
  form: { template: 'facts', country: 'US', topic: '', niche: '', notes: '', appInfo: '', clip: '', uploadFile: '', uploadName: '', gender: 'male', ttsProvider: 'default', imageProvider: 'default', renderer: 'ffmpeg', style: 'default', count: 1, reviewFirst: false, pubMode: 'none', targets: ['instagram'] },
};

// ---------- routing ----------
const ROUTES = ['create', 'library', 'countries', 'autopilot', 'system'];
function route() {
  const r = location.hash.replace('#', '');
  state.route = ROUTES.includes(r) ? r : 'create';
  $$('#nav a').forEach((a) => (a.dataset.route === state.route ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  $('#shell').classList.toggle('no-stage', !['create', 'library'].includes(state.route));
  renderView();
  renderStage(true);
}
window.addEventListener('hashchange', route);

// ---------- views ----------
const cloud = () => state.meta?.mode === 'cloud';
const countryOf = (code) => state.meta.countries.find((c) => c.code === code);
const templateOf = (id) => state.meta.templates.find((t) => t.id === id);

function renderView() {
  const v = $('#view');
  v.innerHTML = { create: createView, library: libraryView, countries: countriesView, autopilot: autopilotView, system: systemView }[state.route]();
}

function createView() {
  const f = state.form;
  const c = countryOf(f.country);
  const tpl = templateOf(f.template);
  const k = state.meta.keys;
  const blocking = cloud()
    ? (state.meta.secretsKnown && !k.anthropic ? `<div class="error-box">Add <code>ANTHROPIC_API_KEY</code> as a secret in your GitHub repository. Claude writes every script, so nothing can be made without it. <a href="${esc(state.meta.secretsUrl)}" target="_blank" rel="noopener">Open secrets</a></div>` : '')
    : (!state.meta.demo && !k.anthropic ? `<div class="error-box">Add <code>ANTHROPIC_API_KEY</code> to your <code>.env</code> file and restart. Claude writes every script, so nothing can be made without it. <a href="#system">See setup</a></div>` : '');
  return `
  <header class="page-head"><h1>Make a video</h1><p>${cloud() ? 'Pick a format and a market. GitHub makes the video for you in a few minutes: Claude writes the script, then images, a voice-over and captions are made and rendered. You can close this page while it works.' : 'Pick a format and a market. Claude writes the script, then images, a voice-over and captions are made and rendered into a vertical video.'}</p></header>
  ${blocking}
  <form id="create-form" autocomplete="off">
    <section class="section">
      <h2>Format</h2>
      <div class="tiles" role="radiogroup" aria-label="Video format">
        ${state.meta.templates.map((t) => `<button type="button" class="tile" role="radio" aria-checked="${t.id === f.template}" data-template="${t.id}">
          <span class="poster t-${t.id}">${POSTERS[t.id]}</span><span><b>${esc(t.label)}</b><small>${esc(t.blurb)}</small></span></button>`).join('')}
      </div>
    </section>

    <section class="section">
      <h2>Market and topic</h2>
      <div class="row">
        <div class="field"><label for="country">Country</label>
          <select id="country" data-k="country">${state.meta.countries.map((x) => `<option value="${x.code}" ${x.code === f.country ? 'selected' : ''}>${x.flag} ${esc(x.name)}</option>`).join('')}</select>
          <span class="hint">Voices: ${esc(c.voices.male)} (male) or ${esc(c.voices.female)} (female). Posts around ${c.windows.join(' and ')}, ${esc(c.timezone.replace('_', ' '))} time.</span>
        </div>
        <div class="field"><label for="niche">Channel niche (optional)</label>
          <input id="niche" type="text" data-k="niche" value="${esc(f.niche || state.meta.settings.niche)}" placeholder="Space and science facts">
          <span class="hint">Helps Claude pick angles that fit your channel.</span></div>
      </div>
      <div class="field" style="margin-top:14px"><label for="topic">Topic</label>
        <textarea id="topic" data-k="topic" placeholder="Leave empty and Claude picks a fresh topic for ${esc(c.name)}">${esc(f.topic)}</textarea>
        ${cloud() && !state.meta.canSuggest ? '' : `<div class="actions"><button type="button" class="btn small quiet" data-action="suggest" ${state.suggesting ? 'disabled' : ''}>${state.suggesting ? 'Thinking…' : `Suggest topics for ${esc(c.name)}`}</button></div>`}
        ${state.topics.length ? `<div class="chips">${state.topics.map((t, i) => `<button type="button" class="chip" data-topic="${i}" title="${esc(t.angle)}">${esc(t.topic)}</button>`).join('')}</div>` : ''}
      </div>
      ${tpl.needsUpload ? `
      <div class="row" style="margin-top:14px">
        <div class="field"><label for="appInfo">About the app or game</label>
          <textarea id="appInfo" data-k="appInfo" placeholder="Snake Escape: a puzzle game where you tap snakes to free a little mouse.">${esc(f.appInfo || state.meta.settings.appInfo)}</textarea></div>
        ${cloud() ? `<div class="field"><label for="clip">Screen recording file name</label>
          <input id="clip" type="text" data-k="clip" value="${esc(f.clip)}" placeholder="Leave empty to use the first video in the promo folder">
          <span class="hint">Upload your recording to the <code>promo</code> folder of your GitHub repository (Add file, then Upload files). Then type its name here.</span></div>` : `<div class="field"><label for="upload">Screen recording</label>
          <input id="upload" type="file" accept="video/*" data-action="upload">
          <span class="hint">${f.uploadFile ? `Uploaded: ${esc(f.uploadName)}` : 'Optional. Shown in the scenes where Claude says "show the app".'}</span></div>`}
      </div>` : ''}
    </section>

    <section class="section">
      <h2>Posting</h2>
      <div role="radiogroup" aria-label="When to post">
        ${[['none', 'Save only', 'Review the video first, then post from Your videos.'], ['best', 'Schedule at the best time', `Zernio publishes at the next window for ${esc(c.name)}: ${esc(c.nextSlot)}.`], ['now', 'Post right away', 'Publishes as soon as the render finishes.']].map(([val, label, sub]) => `
        <label class="check"><input type="radio" name="pub" value="${val}" data-k="pubMode" ${f.pubMode === val ? 'checked' : ''}><span>${label}<small>${sub}</small></span></label>`).join('')}
      </div>
      ${f.pubMode !== 'none' ? `<div class="field" style="margin-top:10px"><span class="lbl">Where to post</span>
        ${Object.entries(TARGET_LABELS).map(([val, label]) => `<label class="check"><input type="checkbox" data-target="${val}" ${f.targets.includes(val) ? 'checked' : ''}><span>${label}</span></label>`).join('')}</div>` : ''}
    </section>

    <details class="more section">
      <summary>${cloud() ? 'Voice and extra instructions' : 'Voice, images and render options'}</summary>
      <div class="row">
        <div class="field"><label for="gender">Voice</label><select id="gender" data-k="gender"><option value="male" ${f.gender === 'male' ? 'selected' : ''}>Male</option><option value="female" ${f.gender === 'female' ? 'selected' : ''}>Female</option></select></div>
        ${cloud() ? `<div class="field"><label for="style">Look</label><select id="style" data-k="style">
          ${[['default', `Default (${state.meta.defaults.style || 'classic'})`], ['animated', 'Animated: moving captions, transitions, headline'], ['classic', 'Classic: faster to make']].map(([v, l]) => `<option value="${v}" ${f.style === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label for="tts">Voice engine</label><select id="tts" data-k="ttsProvider">
          ${[['default', `Default (${state.meta.defaults.ttsProvider})`], ['edge', 'Edge neural voices (free)'], ['google', 'Google Gemini'], ['openai', 'OpenAI'], ['elevenlabs', 'ElevenLabs']].map(([v, l]) => `<option value="${v}" ${f.ttsProvider === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label for="img">Pictures</label><select id="img" data-k="imageProvider">
          ${[['default', `Default (${state.meta.defaults.imageProvider})`], ['google', `Google (${esc(state.meta.defaults.geminiImageModel)})`], ['openai', `OpenAI (${esc(state.meta.defaults.openaiImageModel)})`], ['pollinations', 'Pollinations (free)']].map(([v, l]) => `<option value="${v}" ${f.imageProvider === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label for="count">How many videos</label><select id="count" data-k="count">
          ${[1, 2, 3, 4].map((n) => `<option value="${n}" ${Number(f.count) === n ? 'selected' : ''}>${n}${n > 1 ? ' (Claude picks the other topics)' : ''}</option>`).join('')}</select></div>` : `<div class="field"><label for="tts">Voice engine</label><select id="tts" data-k="ttsProvider">
          ${[['default', `Default (${state.meta.defaults.ttsProvider})`], ['edge', 'Edge neural voices (free)'], ['openai', 'OpenAI'], ['google', 'Google Gemini'], ['elevenlabs', 'ElevenLabs']].map(([v, l]) => `<option value="${v}" ${f.ttsProvider === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label for="img">Image engine</label><select id="img" data-k="imageProvider">
          ${[['default', `Default (${state.meta.defaults.imageProvider})`], ['openai', `OpenAI (${esc(state.meta.defaults.openaiImageModel)})`], ['google', `Google (${esc(state.meta.defaults.geminiImageModel)})`], ['pollinations', 'Pollinations (free)']].map(([v, l]) => `<option value="${v}" ${f.imageProvider === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label for="renderer">Renderer</label><select id="renderer" data-k="renderer">
          <option value="ffmpeg" ${f.renderer === 'ffmpeg' ? 'selected' : ''}>FFmpeg (fast, no browser)</option><option value="remotion" ${f.renderer === 'remotion' ? 'selected' : ''}>Remotion (animated captions and transitions)</option><option value="hyperframes" ${f.renderer === 'hyperframes' ? 'selected' : ''}>HyperFrames (HTML to video)</option></select></div>`}
      </div>
      <div class="field" style="margin-top:14px"><label for="notes">Extra instructions for Claude</label><textarea id="notes" data-k="notes" placeholder="Keep it under 30 seconds. End with a question about the viewer's own country.">${esc(f.notes)}</textarea></div>
      ${cloud() ? '' : `<label class="check"><input type="checkbox" data-k="reviewFirst" ${f.reviewFirst ? 'checked' : ''}><span>Let me review the script before images and voice are made<small>Saves credits when a script needs changes.</small></span></label>`}
    </details>

    ${state.formError ? `<div class="error-box">${esc(state.formError)}</div>` : ''}
    <div class="actions" style="margin-top:22px"><button class="btn primary" type="submit">Make video</button></div>
  </form>`;
}

function libraryView() {
  const jobs = state.jobs;
  return `<header class="page-head"><h1>Your videos</h1><p>Everything you have made. Select a video to preview it, copy its caption or post it.</p></header>
  ${jobs.length ? `<div class="list">${jobs.map((j) => `
    <button class="item" data-job="${j.id}" aria-current="${j.id === state.active}">
      <span class="thumb" style="${j.cover ? `background-image:url(${j.cover})` : ''}"></span>
      <span><span class="t">${esc(j.title)}</span><span class="m">${esc(countryOf(j.country)?.name || j.country)} · ${esc(templateOf(j.template)?.label || j.template)}${j.duration ? ` · ${Math.round(j.duration)}s` : ''}</span></span>
      <span class="status ${j.status}">${STATUS_LABELS[j.status] || j.status}${j.status === 'ready' || j.status === 'posted' ? '' : ''}</span>
    </button>`).join('')}</div>`
    : `<div class="empty"><p>No videos yet. Make your first one in a couple of minutes.</p><a class="btn hl" href="#create" style="text-decoration:none;display:inline-grid;align-items:center">Make a video</a></div>`}`;
}

function countriesView() {
  const rows = state.meta.countries;
  return `<header class="page-head"><h1>Countries</h1><p>Each country has its own language, voice, time zone and posting windows. Add the Zernio account IDs that should publish for that market. Posting windows are starting points: change them once your analytics show when your audience is online.</p></header>
  <div class="actions" style="margin-bottom:16px"><button class="btn small" data-action="find-accounts">Find my Zernio accounts</button><span class="hint">${cloud() ? 'Asks GitHub to list the accounts connected in Zernio. The first time takes about a minute: tap it again after that.' : 'Lists the Instagram and YouTube accounts connected in Zernio, with their IDs.'}</span></div>
  ${state.accounts ? `<div class="copy" style="margin:0 0 18px">${state.accounts.length ? state.accounts.map((a) => `${esc(a.platform)} · ${esc(a.username || a.displayName || '')} · <code>${esc(a.id)}</code>`).join('\n') : 'No accounts found. Connect Instagram or YouTube in your Zernio dashboard first.'}</div>` : ''}
  <table class="table"><thead><tr><th>Country</th><th>Posting windows</th><th>Instagram account ID</th><th>YouTube account ID</th></tr></thead><tbody>
  ${rows.map((c) => `<tr data-c="${c.code}"><td>${c.flag} ${esc(c.name)}<br><span class="hint">${esc(c.timezone)}</span></td>
    <td><input type="text" data-f="windows" value="${esc(c.windows.join(', '))}" aria-label="Posting windows for ${esc(c.name)}" size="12"></td>
    <td><input type="text" data-f="ig" value="${esc(c.instagramAccountId)}" aria-label="Instagram account ID for ${esc(c.name)}" placeholder="uses default"></td>
    <td><input type="text" data-f="yt" value="${esc(c.youtubeAccountId)}" aria-label="YouTube account ID for ${esc(c.name)}" placeholder="uses default"></td></tr>`).join('')}
  </tbody></table>
  <div class="actions" style="margin-top:18px"><button class="btn primary" data-action="save-countries">Save countries</button></div>`;
}

function autopilotView() {
  const a = state.autopilot || (state.autopilot = structuredClone(state.meta.settings.autopilot || { enabled: false, runAtHour: 9, rules: [] }));
  return `<header class="page-head"><h1>Autopilot</h1><p>${cloud() ? 'Once a day, GitHub asks Claude for fresh topics per market, makes the videos and hands them to Zernio to publish at each country\u2019s posting windows. Nothing has to be switched on while it runs.' : 'Once a day, ReelForge asks Claude for fresh topics per market, makes the videos and hands them to Zernio to publish at each country\u2019s posting windows. This computer only needs to be on while videos are being made.'}</p></header>
  <label class="check"><input type="checkbox" data-ap="enabled" ${a.enabled ? 'checked' : ''}><span>Run every day<small>${cloud() ? 'GitHub starts the run early each morning (about 03:23 UTC). It can start a little late. To change the time, edit the schedule line in <code>.github/workflows/reelforge.yml</code>.' : 'Starts after the hour below, based on this computer\u2019s clock.'}</small></span></label>
  ${cloud() ? '<div style="height:16px"></div>' : `<div class="field" style="max-width:240px;margin:12px 0 20px"><label for="hour">Start making videos at</label>
    <select id="hour" data-ap="runAtHour">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${a.runAtHour === h ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('')}</select></div>`}
  <h2 style="margin-bottom:10px">Rules</h2>
  ${a.rules.length ? `<table class="table"><thead><tr><th>Country</th><th>Format</th><th>Per day</th><th>Post to</th><th></th></tr></thead><tbody>
  ${a.rules.map((r, i) => `<tr data-rule="${i}">
    <td><select data-r="country" aria-label="Country">${state.meta.countries.map((c) => `<option value="${c.code}" ${c.code === r.country ? 'selected' : ''}>${c.flag} ${esc(c.name)}</option>`).join('')}</select></td>
    <td><select data-r="template" aria-label="Format">${state.meta.templates.filter((t) => !t.needsUpload).map((t) => `<option value="${t.id}" ${t.id === r.template ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></td>
    <td><select data-r="perDay" aria-label="Videos per day">${[1, 2, 3, 4].map((n) => `<option ${n === r.perDay ? 'selected' : ''}>${n}</option>`).join('')}</select></td>
    <td>${Object.entries(TARGET_LABELS).map(([val, l]) => `<label class="check" style="padding:2px 0"><input type="checkbox" data-rt="${val}" ${r.targets?.includes(val) ? 'checked' : ''}><span style="font-size:13px">${l.replace(/ \(.*\)/, '')}</span></label>`).join('')}</td>
    <td><button class="btn small quiet" data-action="del-rule" data-i="${i}">Remove</button></td></tr>`).join('')}</tbody></table>`
    : '<p class="hint" style="margin-bottom:12px">No rules yet. Add one per country you want to publish in.</p>'}
  <div class="actions" style="margin-top:16px"><button class="btn small" data-action="add-rule">Add a rule</button></div>
  ${cloud() ? `<div class="row" style="margin-top:22px">
    <div class="field"><label for="ap-style">Video look</label><select id="ap-style" data-aps="style">
      ${[['animated', 'Animated (Remotion)'], ['classic', 'Classic (FFmpeg, faster)']].map(([v, l]) => `<option value="${v}" ${a.style === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="field"><label for="ap-source">Daily videos come from</label><select id="ap-source" data-aps="source">
      ${[['rules', 'The rules above'], ['notion', 'My Notion calendar'], ['both', 'Both']].map(([v, l]) => `<option value="${v}" ${a.source === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
  </div>` : ''}
  <div class="actions" style="margin-top:26px"><button class="btn primary" data-action="save-autopilot">Save autopilot</button><button class="btn" data-action="run-autopilot">Run all rules now</button></div>
  <p class="hint" style="margin-top:12px">Promo videos are not available here because they need a screen recording you upload yourself.</p>
  ${cloud() ? notionCard() : ''}`;
}

function notionCard() {
  const has = state.meta.keys?.notion;
  return `<section class="section" style="margin-top:34px">
    <h2 style="margin-bottom:6px">Notion content calendar</h2>
    <p class="hint" style="margin-bottom:14px">${has
      ? 'One row per video: Topic, Date and Status. Rows marked Ready are made on their date, and ReelForge writes the video link and caption back into the row.'
      : 'Add a NOTION_TOKEN secret to plan your videos in Notion. NOTION.md in your repository has the steps.'}</p>
    ${has ? `<div class="actions"><button class="btn small" data-action="notion" data-n="setup">Set up calendar</button><button class="btn small" data-action="notion" data-n="plan">Plan the next 7 days</button><button class="btn small" data-action="notion" data-n="make">Make due videos now</button></div>` : ''}
  </section>`;
}

function accessLabel(mode) {
  if (mode === 'cloudflare-access') return { name: 'Cloudflare Access', sub: 'Sign-in is checked on every request. Requests without a valid Access token are refused.' };
  if (mode === 'password') return { name: 'Password', sub: 'The browser asks for the ADMIN_PASSWORD from your .env file.' };
  return { name: 'No login (this computer only)', sub: 'Fine on localhost. Before you publish it with Cloudflare, set up Access or a password. See CLOUDFLARE.md.' };
}

function cloudSystemView() {
  const m = state.meta;
  const k = m.keys;
  const link = (href, label) => `<a class="btn small" style="text-decoration:none" href="${esc(href)}" target="_blank" rel="noopener">${label}</a>`;
  const pill = (ok, on = 'Added', off = 'Not added') => (m.secretsKnown ? `<span class="pill ${ok ? 'on' : 'off'}">${ok ? on : off}</span>` : '<span class="pill off">Unknown</span>');
  const kv = (name, sub, ok, on, off) => `<div class="kv"><div>${name}<small>${sub}</small></div>${pill(ok, on, off)}</div>`;
  return `<header class="page-head"><h1>Setup</h1><p>Your API keys live as secrets in your private GitHub repository. They never reach this page. It only shows whether each one has been added.</p></header>
  <section class="section"><h2>Where videos are made</h2>
    <div class="kv"><div>${esc(m.repo)}<small>Private repository. GitHub makes each video and keeps it here as a release.</small></div></div>
    <div class="actions" style="margin-top:12px">${link(m.repoUrl, 'Open repository')}${link(m.actionsUrl, 'See runs')}${link(m.secretsUrl, 'Add or change secrets')}</div>
  </section>
  <section class="section"><h2>Who can open this page</h2>
    <div class="kv"><div>Password<small>Only someone with your dashboard password can open this page. You stay signed in on this device for 30 days.</small></div><span class="pill on">On</span></div>
    <div class="actions" style="margin-top:12px"><a class="btn small" style="text-decoration:none" href="/logout">Log out</a></div>
  </section>
  <section class="section"><h2>Secrets</h2>
    ${m.secretsKnown ? '' : `<p class="hint" style="max-width:70ch;margin-bottom:10px">The dashboard cannot see your secrets yet. Videos still work. To see this list, give the dashboard\u2019s GitHub token the read permission for Secrets, then run Deploy dashboard again.</p>`}
    ${kv('ANTHROPIC_API_KEY', 'Claude writes the scripts. Required.', k.anthropic)}
    ${kv('ZERNIO_API_KEY', 'Posts to Instagram, and to YouTube if you choose', k.zernio)}
    ${kv('ZERNIO_INSTAGRAM_ACCOUNT_ID', 'Default account. Per-country IDs are under Countries.', k.zernioInstagramAccount)}
    ${kv('OPENAI_API_KEY', 'Optional: images, voice and caption timing', k.openai)}
    ${kv('GEMINI_API_KEY', 'Optional: images and voice', k.google)}
    ${kv('ELEVENLABS_API_KEY', 'Optional: the most natural voices', k.elevenlabs)}
    ${kv('GROQ_API_KEY', 'Optional: free caption timing', k.groq)}
  </section>
  <section class="section"><h2>Things to know</h2>
    <p class="hint" style="max-width:70ch">Without an image or voice key, videos use free voices and pictures, which look plainer. Instagram needs a Business or Creator account. For YouTube, post through Zernio: posting straight to YouTube needs a one-time sign-in that has to be done on a computer. A private GitHub repository includes 2,000 free minutes of video-making each month. A video usually takes a few minutes. Your first run will show the exact time.</p>
  </section>`;
}

function systemView() {
  if (cloud()) return cloudSystemView();
  const m = state.meta;
  const k = m.keys;
  const pill = (ok, on = 'Connected', off = 'Missing') => `<span class="pill ${ok ? 'on' : 'off'}">${ok ? on : off}</span>`;
  const kv = (name, sub, ok, on, off) => `<div class="kv"><div>${name}<small>${sub}</small></div>${pill(ok, on, off)}</div>`;
  const t = m.tools;
  return `<header class="page-head"><h1>Setup</h1><p>Keys live in the <code>.env</code> file on the computer running ReelForge. They are never sent to this page. Edit the file, then restart the app.</p></header>
  <section class="section"><h2>Who can open this page</h2>
    ${kv(accessLabel(m.access).name, accessLabel(m.access).sub, m.access !== 'local-only', 'On', 'Off')}
    ${m.publicUrl ? `<p class="hint" style="margin-top:10px">Public address: <code>${esc(m.publicUrl)}</code>. YouTube redirect URI: <code>${esc(m.youtubeRedirect)}</code></p>` : ''}
  </section>
  <section class="section"><h2>Keys</h2>
    ${kv('Anthropic (Claude)', `Writes scripts and topic ideas · model ${esc(m.defaults.claudeModel)}`, k.anthropic)}
    ${kv('OpenAI', `Images (${esc(m.defaults.openaiImageModel)}), voice and caption timing`, k.openai, 'Connected', 'Not set')}
    ${kv('Google Gemini', `Images (${esc(m.defaults.geminiImageModel)}) and voice`, k.google, 'Connected', 'Not set')}
    ${kv('ElevenLabs', 'Most natural voices, with exact word timing', k.elevenlabs, 'Connected', 'Not set')}
    ${kv('Groq', 'Free hosted Whisper for caption timing', k.groq, 'Connected', 'Not set')}
    ${kv('Zernio', 'Publishes to Instagram, and to YouTube if you choose', k.zernio)}
    ${kv('Zernio Instagram account ID', 'Default account, per-country IDs live under Countries', k.zernioInstagramAccount, 'Set', 'Not set')}
    ${kv('YouTube (direct API)', `${k.youtubeDirect ? 'Client ID and secret found' : 'Needs YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET'}`, m.youtubeConnected, 'Connected', k.youtubeDirect ? 'Not connected' : 'Not set')}
    ${k.youtubeDirect && !m.youtubeConnected ? '<div class="actions" style="margin-top:12px"><a class="btn hl" style="text-decoration:none" href="/auth/youtube">Connect YouTube</a></div>' : ''}
  </section>
  <section class="section"><h2>Tools on this computer</h2>
    ${kv('FFmpeg', esc(t.ffmpeg || 'Install it from ffmpeg.org. Required to render.'), Boolean(t.ffmpeg), 'Found', 'Not found')}
    ${kv('Python', esc(t.python || 'Optional. Only needed for local Whisper.'), Boolean(t.python), 'Found', 'Not found')}
    ${kv('faster-whisper', 'Free local caption timing. Run <code>pip install faster-whisper</code>', Boolean(t.fasterWhisper), 'Found', 'Not installed')}
  </section>
  <section class="section"><h2>Things to know</h2>
    <p class="hint" style="max-width:70ch">YouTube: uploads through the direct API from a Google project that has not passed YouTube's audit are locked to private, and the default quota is about 100 uploads a day. Posting to YouTube through Zernio avoids this. Instagram needs a Business or Creator account. Read <code>README.md</code> for the full setup.</p>
  </section>`;
}

// ---------- stage (preview column) ----------
let idleTimer;
let lastSig = '';
const STEPS = ['Write the script', 'Make images and voice', 'Sync the captions', 'Render the video', 'Post'];
const STAGE_INDEX = { queued: -1, script: 0, review: 0, media: 1, captions: 2, render: 3, publish: 4, done: 5 };

function stepsFor(job) {
  const wantsPost = job.params.publish?.mode !== 'none' && job.params.publish?.targets?.length;
  const list = wantsPost ? STEPS : STEPS.slice(0, 4);
  const idx = STAGE_INDEX[job.stage] ?? -1;
  return list.map((label, i) => {
    let cls = '';
    if (job.status === 'failed') cls = i < idx ? 'done' : i === Math.max(idx, 0) ? 'fail' : '';
    else if (job.status === 'needs_review') cls = i === 0 ? 'done' : '';
    else if (job.stage === 'done') cls = i < 4 || job.posts?.some((p) => !p.error) ? 'done' : '';
    else cls = i < idx ? 'done' : i === idx ? 'active' : '';
    const pct = cls === 'active' && job.stage !== 'queued' ? `${Math.round(job.progress * 100)}%` : '';
    return `<li class="${cls}"><span>${label}</span><span class="hint">${pct}</span></li>`;
  }).join('');
}

function idlePhone(job) {
  const tpl = job?.params.template || state.form.template;
  const busy = job && ['queued', 'running'].includes(job.status);
  return `<div class="phone"><div class="phone-in t-${tpl}"><div class="idle"><div class="cap" id="idle-cap"></div>${busy ? `<div class="busy">${esc(job.logs.at(-1)?.replace(/^\d\d:\d\d:\d\d\s+/, '') || 'Starting…')}</div>` : ''}</div></div></div>`;
}

function startIdle() {
  clearInterval(idleTimer);
  const cap = $('#idle-cap');
  if (!cap) return;
  const text = (state.job?.params.topic || state.form.topic || 'Your topic appears here, one highlighted word at a time').split(/\s+/).filter(Boolean).slice(0, 40);
  let i = 0;
  const draw = () => {
    const start = Math.floor(i / 3) * 3;
    const chunk = text.slice(start, start + 3);
    cap.innerHTML = chunk.map((w, j) => (start + j === i ? `<span class="on">${esc(w.toUpperCase())}</span>` : esc(w.toUpperCase()))).join(' ');
    i = (i + 1) % text.length;
  };
  draw();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) idleTimer = setInterval(draw, 480);
}

function sceneStrip(job) {
  if (!job.timeline?.length || !job.assets?.images?.length) return '';
  const total = job.timeline.reduce((a, s) => a + s.duration, 0);
  return `<div class="strip" role="img" aria-label="Scene lengths">${job.timeline.map((s, i) => {
    const f = job.assets.images[i]?.file;
    const name = f ? f.split(/[\\/]/).pop() : '';
    return `<i style="flex:${(s.duration / total).toFixed(3)};${name ? `background-image:url(/media/${job.id}/${name})` : ''}" title="${s.duration.toFixed(1)}s"></i>`;
  }).join('')}</div>`;
}

// Live status of the latest videos and runs, shown in the side panel. Tap one to open it.
function recentList(skip = '') {
  const jobs = state.jobs.filter((j) => j.id !== skip).slice(0, 8);
  if (!jobs.length) return '';
  const pct = (j) => (['queued', 'running', 'publishing'].includes(j.status) ? ` · ${Math.round((j.progress || 0) * 100)}%` : '');
  return `<div class="sub"><h3>${skip ? 'Other videos' : 'Recent videos'}</h3><div class="list">${jobs.map((j) => `
    <button class="item" data-job="${j.id}">
      <span class="thumb" style="${j.cover ? `background-image:url(${j.cover})` : ''}"></span>
      <span><span class="t">${esc(j.title)}</span><span class="m">${esc(countryOf(j.country)?.name || j.country || '')}${j.duration ? ` · ${Math.round(j.duration)}s` : ''}</span></span>
      <span class="status ${j.status}">${STATUS_LABELS[j.status] || j.status}${pct(j)}</span>
    </button>`).join('')}</div></div>`;
}

function renderRecent() {
  const box = $('#stage-recent');
  if (!box) return;
  const skip = state.job?.id || state.active || '';
  const sig = `${skip}|${state.jobs.slice(0, 9).map((j) => `${j.id}:${j.status}:${Math.round((j.progress || 0) * 20)}:${j.cover || ''}`).join(',')}`;
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.innerHTML = recentList(skip);
}

function renderStage(force = false) {
  const el = $('#stage');
  if (!['create', 'library'].includes(state.route)) { clearInterval(idleTimer); return; }
  const job = state.job;
  // The list of other videos updates on its own, so a playing video is never reloaded when another one changes.
  const sig = job ? `${job.id}|${job.status}|${job.stage}|${Math.round(job.progress * 100)}|${job.posts?.length}|${job.logs?.length}|${job.error}|${JSON.stringify(state.postTargets)}` : `none|${state.form.template}`;
  if (!force && sig === lastSig) return renderRecent();
  lastSig = sig;

  if (!job) {
    el.innerHTML = `${idlePhone(null)}<div class="stage-title"><h3>Preview</h3><p>Your video shows up here while it is being made.</p></div><div id="stage-recent"></div>`;
    startIdle();
    return renderRecent();
  }
  const plan = job.plan;
  const c = countryOf(job.params.country);
  let phone;
  if (job.video) phone = `<div class="phone"><div class="phone-in"><video src="${job.video.url}?v=${job.duration}" poster="${job.cover}" controls playsinline loop></video></div></div>`;
  else phone = idlePhone(job);

  const ready = job.video && !['queued', 'running', 'publishing'].includes(job.status);
  const posts = (job.posts || []).filter((p) => !p.error).flatMap((p) => p.results.map((r) => `<div class="posted-line">${esc(r.platforms.join(' + '))} · ${esc(r.when === 'now' ? 'published' : `scheduled for ${r.when}`)}${r.url ? ` · <a href="${esc(r.url)}" target="_blank" rel="noopener">open</a>` : ''}${r.privacy === 'private' ? ' · kept private by YouTube' : ''}</div>`));
  const caption = plan ? `${plan.caption}\n\n${plan.hashtags.map((t) => '#' + t).join(' ')}` : '';

  el.innerHTML = `${phone}
  <div class="stage-title"><h3>${esc(plan?.title || job.params.topic || job.title || '')}</h3><p>${esc(c?.flag || '')} ${esc(c?.name || '')} · ${esc(templateOf(job.params.template)?.label || '')}${job.duration ? ` · ${Math.round(job.duration)}s` : ''}</p></div>
  <ul class="steps">${job.status === 'needs_review' ? stepsFor(job).replace('<li class="done"><span>Write the script', '<li class="active"><span>Review the script') : stepsFor(job)}</ul>
  ${job.error ? `<div class="error-box">${esc(job.error)}</div>` : ''}
  ${(() => { const last = job.posts?.at(-1); return last?.error ? `<div class="error-box"><b>Posting failed.</b> ${esc(last.error)}</div>` : ''; })()}
  ${job.status === 'failed' ? `<div class="actions" style="margin-top:12px"><button class="btn small" data-action="rerun">${cloud() ? 'Try again' : 'Try again (keeps finished images and voice)'}</button>${job.runUrl ? `<a class="btn small quiet" style="text-decoration:none" href="${esc(job.runUrl)}" target="_blank" rel="noopener">See why on GitHub</a>` : ''}</div>` : ''}
  ${job.status === 'needs_review' ? reviewBlock(job) : ''}
  ${sceneStrip(job)}
  ${ready ? `
  <div class="sub"><h3>Post it</h3>
    ${Object.entries(TARGET_LABELS).map(([val, l]) => `<label class="check" style="padding:2px 0"><input type="checkbox" data-ptarget="${val}" ${state.postTargets.includes(val) ? 'checked' : ''}><span style="font-size:14px">${l}</span></label>`).join('')}
    <div class="actions" style="margin-top:6px"><button class="btn hl small" data-action="publish" data-mode="best">Schedule for ${esc(c?.nextSlot || 'the next window')}</button><button class="btn small" data-action="publish" data-mode="now">Post now</button></div>
    ${posts.join('')}
  </div>
  <div class="sub"><h3>Caption</h3><div class="copy">${esc(caption)}</div><div class="actions"><button class="btn small quiet" data-action="copy" data-text="${esc(caption)}">Copy caption</button><a class="btn small quiet" style="text-decoration:none" href="${job.video.url}" download="${esc(plan.title)}.mp4">Download video</a></div></div>` : ''}
  ${plan && job.status !== 'needs_review' ? `<div class="sub"><h3>Script</h3>${plan.scenes.map((s) => `<details class="scene"><summary>${esc(s.narration)}</summary><p>Image: ${esc(s.imagePrompt)}</p></details>`).join('')}</div>` : ''}
  <div class="sub"><details><summary class="hint" style="cursor:pointer">Activity log</summary><div class="log">${esc(job.logs.join('\n'))}</div></details></div>
  ${['ready', 'posted', 'failed', 'needs_review'].includes(job.status) ? `<div class="actions" style="margin-top:14px"><button class="btn small quiet" data-action="remake">Start over with a new script</button><button class="btn small quiet" data-action="delete">Delete</button></div>` : ''}
  <div id="stage-recent"></div>`;
  renderRecent();
  if (!job.video) startIdle(); else clearInterval(idleTimer);
}

function reviewBlock(job) {
  return `<div class="sub review"><h3>Check the script</h3><p class="hint">Edit any line. Images and voice are only made after you approve.</p>
    ${job.plan.scenes.map((s, i) => `<div class="field" data-scene="${i}"><label>Narration</label><textarea data-sn="${i}">${esc(s.narration)}</textarea><label>Image prompt</label><textarea data-sp="${i}">${esc(s.imagePrompt)}</textarea></div>`).join('')}
    <div class="actions"><button class="btn primary" data-action="approve">Approve and make the video</button></div></div>`;
}

// ---------- data refresh ----------
async function loadJobs() {
  state.jobs = await api('/api/jobs');
  $('#lib-count').textContent = state.jobs.length || '';
  renderStage();
  if (state.route === 'library') {
    const scroll = window.scrollY;
    renderView();
    window.scrollTo(0, scroll);
  }
}

async function loadActive() {
  if (!state.active) return;
  try {
    state.job = await api(`/api/jobs/${state.active}`);
  } catch {
    state.active = null;
    state.job = null;
  }
  renderStage();
}

function selectJob(id) {
  state.active = id;
  state.job = null;
  const j = state.jobs.find((x) => x.id === id);
  state.postTargets = ['instagram'];
  loadActive().then(() => {
    state.postTargets = state.job?.params.publish?.targets?.length ? [...state.job.params.publish.targets] : ['instagram'];
    renderStage(true);
  });
  if (state.route === 'library') renderView();
}

// ---------- events ----------
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.k) state.form[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value;
  if (t.dataset.k === 'topic' && !state.job) startIdle();
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset.k === 'country' || t.dataset.k === 'pubMode') { state.form[t.dataset.k] = t.value; renderView(); return; }
  if (t.dataset.target) {
    const set = new Set(state.form.targets);
    t.checked ? set.add(t.dataset.target) : set.delete(t.dataset.target);
    state.form.targets = [...set];
  }
  if (t.dataset.ptarget) {
    const set = new Set(state.postTargets);
    t.checked ? set.add(t.dataset.ptarget) : set.delete(t.dataset.ptarget);
    state.postTargets = [...set];
  }
  if (t.dataset.ap) {
    const a = state.autopilot;
    a[t.dataset.ap] = t.type === 'checkbox' ? t.checked : Number(t.value);
  }
  if (t.dataset.aps) state.autopilot[t.dataset.aps] = t.value;
  if (t.dataset.r) {
    const r = state.autopilot.rules[Number(t.closest('tr').dataset.rule)];
    r[t.dataset.r] = t.dataset.r === 'perDay' ? Number(t.value) : t.value;
  }
  if (t.dataset.rt) {
    const r = state.autopilot.rules[Number(t.closest('tr').dataset.rule)];
    const set = new Set(r.targets || []);
    t.checked ? set.add(t.dataset.rt) : set.delete(t.dataset.rt);
    r.targets = [...set];
  }
  if (t.dataset.action === 'upload' && t.files?.[0]) {
    const file = t.files[0];
    toast('Uploading the recording…');
    try {
      const { file: saved } = await api(`/api/uploads?name=${encodeURIComponent(file.name)}`, { method: 'POST', raw: file });
      state.form.uploadFile = saved;
      state.form.uploadName = file.name;
      renderView();
    } catch (err) {
      toast(err.message);
    }
  }
});

document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'create-form') return;
  e.preventDefault();
  const f = state.form;
  state.formError = '';
  try {
    const job = await api('/api/jobs', { method: 'POST', body: {
      template: f.template, country: f.country, topic: f.topic, niche: f.niche, notes: f.notes, appInfo: f.appInfo, uploadFile: f.uploadFile, clip: f.clip, count: cloud() ? Number(f.count) || 1 : 1, gender: f.gender,
      ttsProvider: f.ttsProvider, imageProvider: f.imageProvider, renderer: f.renderer, style: f.style === 'default' ? '' : f.style, reviewFirst: f.reviewFirst,
      publish: { mode: f.pubMode, targets: f.targets },
    } });
    state.active = job.id;
    state.job = job;
    state.topics = [];
    f.topic = '';
    renderView();
    renderStage(true);
    loadJobs();
    if (innerWidth < 1240) $('#stage').scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    state.formError = err.message;
    renderView();
  }
});

document.addEventListener('click', async (e) => {
  const tile = e.target.closest('[data-template]');
  if (tile) { state.form.template = tile.dataset.template; state.topics = []; renderView(); renderStage(true); return; }
  const chip = e.target.closest('[data-topic]');
  if (chip) { state.form.topic = state.topics[Number(chip.dataset.topic)].topic; renderView(); renderStage(true); return; }
  const item = e.target.closest('[data-job]');
  if (item) return selectJob(item.dataset.job);
  const btn = e.target.closest('[data-action]');
  if (!btn || btn.tagName === 'INPUT') return;
  const act = btn.dataset.action;
  const f = state.form;
  try {
    if (act === 'suggest') {
      state.suggesting = true; renderView();
      state.topics = (await api('/api/topics', { method: 'POST', body: { template: f.template, country: f.country, niche: f.niche } })).topics;
      state.suggesting = false; renderView();
    } else if (act === 'copy') {
      await navigator.clipboard.writeText(btn.dataset.text);
      toast('Caption copied');
    } else if (act === 'publish') {
      if (!state.postTargets.length) return toast('Pick at least one place to post.');
      btn.disabled = true;
      toast(cloud() ? 'Asking GitHub to post it. This takes about a minute.' : 'Sending to Zernio…');
      await api(`/api/jobs/${state.active}/publish`, { method: 'POST', body: { mode: btn.dataset.mode, targets: state.postTargets } });
      if (!cloud()) toast(btn.dataset.mode === 'now' ? 'Published' : 'Scheduled');
      await loadActive(); await loadJobs();
    } else if (act === 'rerun') {
      await api(`/api/jobs/${state.active}/rerun`, { method: 'POST', body: {} }); await loadActive();
    } else if (act === 'remake') {
      if (!confirm('Write a new script and make every image and voice again?')) return;
      await api(`/api/jobs/${state.active}/rerun`, { method: 'POST', body: { fresh: true } }); await loadActive();
    } else if (act === 'approve') {
      const scenes = state.job.plan.scenes.map((_, i) => ({ narration: $(`[data-sn="${i}"]`).value, imagePrompt: $(`[data-sp="${i}"]`).value }));
      await api(`/api/jobs/${state.active}/approve`, { method: 'POST', body: { scenes } }); await loadActive();
    } else if (act === 'delete') {
      if (!confirm('Delete this video and its files?')) return;
      await api(`/api/jobs/${state.active}`, { method: 'DELETE' });
      state.active = null; state.job = null;
      await loadJobs(); renderStage(true);
    } else if (act === 'find-accounts') {
      state.accounts = (await api('/api/zernio/accounts')).accounts; renderView();
    } else if (act === 'save-countries') {
      const countries = {};
      $$('[data-c]').forEach((tr) => {
        countries[tr.dataset.c] = { windows: $('[data-f=windows]', tr).value.split(/[,\s]+/).filter(Boolean), instagramAccountId: $('[data-f=ig]', tr).value, youtubeAccountId: $('[data-f=yt]', tr).value };
      });
      state.meta.settings = await api('/api/settings', { method: 'PUT', body: { countries } });
      await refreshMeta(); toast('Countries saved'); renderView();
    } else if (act === 'add-rule') {
      state.autopilot.rules.push({ country: 'US', template: 'facts', perDay: 1, gender: 'male', targets: ['instagram'] }); renderView();
    } else if (act === 'del-rule') {
      state.autopilot.rules.splice(Number(btn.dataset.i), 1); renderView();
    } else if (act === 'save-autopilot') {
      state.meta.settings = await api('/api/settings', { method: 'PUT', body: { autopilot: state.autopilot } });
      state.autopilot = structuredClone(state.meta.settings.autopilot); toast('Autopilot saved'); renderView();
    } else if (act === 'notion') {
      if (btn.dataset.n === 'make' && !confirm('Make the Notion rows that are Ready and due now? They are posted the way your autopilot posts.')) return;
      const r = await api(`/api/notion/${btn.dataset.n}`, { method: 'POST' });
      toast(r.message); if (btn.dataset.n === 'make') await loadJobs();
    } else if (act === 'run-autopilot') {
      await api('/api/settings', { method: 'PUT', body: { autopilot: state.autopilot } });
      const r = await api('/api/autopilot/run', { method: 'POST' });
      toast(`Started ${r.started} video${r.started === 1 ? '' : 's'}`); await loadJobs();
    }
  } catch (err) {
    state.suggesting = false;
    toast(err.message);
    if (act === 'suggest') renderView();
    if (act === 'publish') loadActive();
  }
});

async function refreshMeta() {
  state.meta = await api('/api/meta');
}

// ---------- boot ----------
(async function boot() {
  await refreshMeta();
  $('#demo-note').hidden = !state.meta.demo;
  $('#logout').hidden = !cloud();
  state.form.niche = state.meta.settings.niche || '';
  await loadJobs();
  route();
  let tick = 0;
  setInterval(async () => {
    tick++;
    if (state.job && ['queued', 'running', 'publishing'].includes(state.job.status)) await loadActive();
    if (tick % 3 === 0) loadJobs().catch(() => {});
  }, state.meta.pollMs || 1500);
})();
