const $ = (id) => document.getElementById(id);
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const state = { scene: 'landing', token: 0, transitioning: false, selected: null };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isCurrent = (token) => token === state.token;
const normalize = (text) => text.normalize('NFKC').replace(/\s+/gu, '').toLocaleLowerCase('ko');
const normalizedNames = new Map(names.map((name) => [normalize(name), name]));

class TerminalAudio {
  constructor() {
    try { this.muted = localStorage.getItem('zero-sound-muted') === 'true'; }
    catch { this.muted = false; }
    this.active = false;
    this.blocked = false;
    this.context = null;
    this.master = null;
    this.fadeToken = 0;
    this.music = new Audio('./assets/Encounter.mp3');
    this.music.loop = true;
    this.music.preload = 'auto';
    this.music.volume = 0;
    this.music.muted = this.muted;
    this.effects = {
      error: new Audio('./assets/Error_s.mp3'),
      static: new Audio('./assets/static.mp3'),
    };
    this.effectTimers = new Map();
    Object.values(this.effects).forEach((sound) => { sound.preload = 'auto'; sound.muted = this.muted; });
    this.updateControls();
  }

  prepareContext() {
    try {
      if (!this.context) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        this.context = new AudioContextClass();
        this.master = this.context.createGain();
        this.master.gain.value = this.muted ? 0 : 1;
        this.master.connect(this.context.destination);
        const length = Math.floor(this.context.sampleRate * 0.026);
        this.keyBuffer = this.context.createBuffer(1, length, this.context.sampleRate);
        const data = this.keyBuffer.getChannelData(0);
        for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.12));
      }
      if (this.context.state === 'suspended') this.context.resume().catch(() => {});
    } catch {  }
  }

  playMusic() {
    if (!this.active || document.hidden) return;
    this.music.play().then(() => { this.blocked = false; this.updateControls(); $('sound-notice').hidden = true; }).catch(() => {
      if (!this.muted && this.active) {
        this.blocked = true;
        this.updateControls();
        $('sound-notice').hidden = false;
        clearTimeout(this.noticeTimer);
        this.noticeTimer = setTimeout(() => { $('sound-notice').hidden = true; }, 7000);
      }
    });
  }

  begin() {
    this.active = true;
    this.prepareContext();
    this.music.currentTime = 0;
    this.music.volume = 0;
    this.playMusic();
  }

  fadeTo(target, duration = 800) {
    const token = ++this.fadeToken;
    const initial = this.music.volume;
    const started = performance.now();
    return new Promise((resolve) => {
      const frame = (now) => {
        if (token !== this.fadeToken) { resolve(); return; }
        const progress = Math.min(1, (now - started) / duration);
        this.music.volume = Math.max(0, Math.min(1, initial + (target - initial) * progress));
        if (progress < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
  }

  async stop() {
    this.active = false;
    this.blocked = false;
    this.updateControls();
    $('sound-notice').hidden = true;
    Object.values(this.effects).forEach((sound) => sound.pause());
    for (const timer of this.effectTimers.values()) clearTimeout(timer);
    await this.fadeTo(0, 500);
    if (!this.active) { this.music.pause(); this.music.currentTime = 0; }
  }

  toggle() {
    if (this.blocked && !this.muted && this.active) {
      this.prepareContext();
      this.playMusic();
      return;
    }
    this.muted = !this.muted;
    try { localStorage.setItem('zero-sound-muted', String(this.muted)); } catch {  }
    this.music.muted = this.muted;
    Object.values(this.effects).forEach((sound) => { sound.muted = this.muted; });
    this.prepareContext();
    if (this.master && this.context) this.master.gain.setValueAtTime(this.muted ? 0 : 1, this.context.currentTime);
    if (!this.muted && this.active) this.playMusic();
    $('sound-notice').hidden = true;
    this.updateControls();
  }

  updateControls() {
    document.body.classList.toggle('muted', this.muted);
    const label = this.blocked && !this.muted ? '소리 재생' : this.muted ? '소리 켜기' : '소리 끄기';
    ['sound-toggle', 'window-sound'].forEach((id) => {
      $(id).setAttribute('aria-label', label);
      $(id).setAttribute('title', label);
      $(id).setAttribute('aria-pressed', String(this.muted));
    });
  }

  key() {
    if (this.muted || !this.context || this.context.state !== 'running' || !this.keyBuffer) return;
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    source.buffer = this.keyBuffer;
    source.playbackRate.value = 0.8 + Math.random() * 0.6;
    filter.type = 'bandpass';
    filter.frequency.value = 1400 + Math.random() * 1800;
    filter.Q.value = 0.65;
    gain.gain.value = 0.22;
    source.connect(filter); filter.connect(gain); gain.connect(this.master);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
    source.start();
  }

  effect(name, volume = 0.15, length = null) {
    if (this.muted || document.hidden) return;
    const sound = this.effects[name];
    if (!sound) return;
    clearTimeout(this.effectTimers.get(name));
    sound.pause();
    sound.currentTime = 0;
    sound.volume = volume;
    sound.play().catch(() => {});
    if (length) this.effectTimers.set(name, setTimeout(() => { sound.pause(); }, length));
  }
}

const sound = new TerminalAudio();
['sound-toggle', 'window-sound'].forEach((id) => $(id).addEventListener('click', () => sound.toggle()));

function showScene(name) {
  document.querySelectorAll('.scene').forEach((scene) => { scene.hidden = scene.id !== name; });
  document.body.dataset.scene = name;
  state.scene = name;
  window.scrollTo({ top: 0, behavior: 'instant' });
}

async function typeLine(element, text, token, speed = 75) {
  element.textContent = '';
  if (reduceMotion.matches) { element.textContent = text; return isCurrent(token); }
  for (const character of Array.from(text)) {
    if (!isCurrent(token)) return false;
    element.textContent += character;
    if (character.trim()) sound.key();
    const extra = /[,，.。…]/u.test(character) ? 170 : 0;
    await pause(speed + Math.random() * 20 + extra);
  }
  return isCurrent(token);
}

async function showDiscovery(token, instant = false) {
  if (!isCurrent(token)) return;
  $('device-stage').classList.remove('awakening');
  $('choices').hidden = true;
  $('discovery-typed').textContent = '';
  $('inspect-button').disabled = false;
  $('leave-button').disabled = false;
  showScene('discovery');
  $('blackout').classList.remove('active');
  const line = '당신은 제로의 태블릿을 주웠습니다.';
  if (instant) $('discovery-typed').textContent = line;
  else {
    await pause(450);
    if (!isCurrent(token)) return;
    if (!await typeLine($('discovery-typed'), line, token, 43)) return;
    await pause(300);
  }
  if (!isCurrent(token)) return;
  $('choices').hidden = false;
  state.transitioning = false;
  $('discovery-line').focus({ preventScroll: true });
}

async function startExperience() {
  if (state.transitioning) return;
  state.transitioning = true;
  const token = ++state.token;
  sound.begin();
  $('blackout').classList.add('active');
  await pause(reduceMotion.matches ? 200 : 650);
  if (!isCurrent(token)) return;
  $('intro-typed').textContent = '';
  $('intro-line').classList.remove('fading');
  showScene('intro');
  await pause(reduceMotion.matches ? 200 : 650);
  if (!isCurrent(token)) return;
  $('blackout').classList.remove('active');
  sound.music.currentTime = 0;
  sound.fadeTo(0.3, 1000);
  await pause(250);
  if (!isCurrent(token)) return;
  if (!await typeLine($('intro-typed'), '「 2090년, 우리는 아직 죽지 않았다. 」', token, 84)) return;
  await pause(1900);
  if (!isCurrent(token)) return;
  $('intro-line').classList.add('fading');
  await pause(reduceMotion.matches ? 200 : 950);
  if (!isCurrent(token)) return;
  await showDiscovery(token);
}

$('start-button').addEventListener('click', startExperience);
$('skip-intro').addEventListener('click', () => {
  if (state.scene !== 'intro') return;
  const token = ++state.token;
  sound.fadeTo(0.3, 500);
  showDiscovery(token, true);
});

async function returnToStart() {
  if (state.transitioning) return;
  state.transitioning = true;
  const token = ++state.token;
  $('blackout').classList.add('active');
  sound.stop();
  document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close());
  await pause(reduceMotion.matches ? 200 : 750);
  if (!isCurrent(token)) return;
  showScene('landing');
  $('boot-flare').classList.remove('active');
  $('device-stage').classList.remove('awakening');
  await pause(300);
  if (!isCurrent(token)) return;
  $('blackout').classList.remove('active');
  state.transitioning = false;
  $('start-button').focus({ preventScroll: true });
}
$('leave-button').addEventListener('click', returnToStart);
$('shutdown-button').addEventListener('click', returnToStart);

function interference() {
  if (reduceMotion.matches) return;
  $('interference').classList.remove('active');
  requestAnimationFrame(() => { $('interference').classList.add('active'); });
}

$('inspect-button').addEventListener('click', async () => {
  if (state.transitioning) return;
  state.transitioning = true;
  const token = ++state.token;
  $('inspect-button').disabled = true;
  $('leave-button').disabled = true;
  $('device-stage').classList.add('awakening');
  sound.key();
  sound.effect('static', 0.065, 750);
  await pause(reduceMotion.matches ? 300 : 1200);
  if (!isCurrent(token)) return;
  $('boot-flare').classList.add('active');
  await pause(reduceMotion.matches ? 100 : 700);
  if (!isCurrent(token)) return;
  showScene('desktop');
  $('boot-flare').classList.remove('active');
  interference();
  await pause(350);
  if (!isCurrent(token)) return;
  state.transitioning = false;
  $('archive-button').focus({ preventScroll: true });
});

function closeDialog(dialog) {
  dialog.close();
  if (dialog.id === 'error-dialog') {
    $('name-search').focus();
    $('name-search').select();
  }
}

document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => closeDialog($(button.dataset.close))));
document.querySelectorAll('dialog').forEach((dialog) => {
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeDialog(dialog);
  });
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); closeDialog(dialog); });
});

$('archive-button').addEventListener('click', () => {
  if (state.transitioning) return;
  sound.key();
  $('records-dialog').showModal();
  $('name-search').focus();
});

function getMatches(query) {
  const key = normalize(query);
  if (!key) return [];
  const filtered = names.filter((name) => normalize(name).includes(key));
  const exact = normalizedNames.get(key);
  if (exact) return [exact, ...filtered.filter((name) => name !== exact)];
  return filtered;
}

function renderSuggestions(query) {
  const filtered = getMatches(query);
  const list = $('name-list');
  list.replaceChildren();
  list.hidden = filtered.length === 0;
  for (const name of filtered.slice(0, 8)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'name-item';
    button.textContent = name;
    button.addEventListener('click', () => {
      $('name-search').value = name;
      openRecord(name);
    });
    list.append(button);
  }
  return filtered;
}

function openRecord(name) {
  if (!normalizedNames.has(normalize(name))) return;
  state.selected = name;
  $('name-list').hidden = true;
  $('empty-reader').hidden = true;
  $('record-content').hidden = false;
  $('record-name').textContent = name;
  const body = $('record-body');
  body.replaceChildren();
  if (entries[name]) {
    for (const paragraph of entries[name]) {
      const p = document.createElement('p');
      p.textContent = paragraph;
      body.append(p);
    }
  } else {
    const p = document.createElement('p');
    p.className = 'pending-record';
    p.textContent = '수정중입니다.';
    body.append(p);
  }
  $('search-status').textContent = name + '의 기록을 열었습니다.';
  $('record-reader').scrollTop = 0;
  $('name-search').blur();
  $('record-name').focus({ preventScroll: true });
  sound.key();
}

$('name-search').addEventListener('input', () => {
  state.selected = null;
  renderSuggestions($('name-search').value);
  $('record-content').hidden = true;
  $('empty-reader').hidden = false;
  $('search-status').textContent = '';
});

$('name-search').addEventListener('keydown', (event) => {
  if (event.isComposing) return;
  if (event.key === 'ArrowDown' && !$('name-list').hidden) {
    event.preventDefault();
    $('name-list').querySelector('button')?.focus();
  }
  if (event.key === 'Escape' && !$('name-list').hidden) {
    event.preventDefault();
    event.stopPropagation();
    $('name-list').hidden = true;
  }
});

$('name-list').addEventListener('keydown', (event) => {
  const buttons = Array.from($('name-list').querySelectorAll('button'));
  const current = buttons.indexOf(document.activeElement);
  if (event.key === 'ArrowDown' && current >= 0) {
    event.preventDefault();
    buttons[(current + 1) % buttons.length].focus();
  } else if (event.key === 'ArrowUp' && current >= 0) {
    event.preventDefault();
    if (current === 0) $('name-search').focus();
    else buttons[current - 1].focus();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    $('name-list').hidden = true;
    $('name-search').focus();
  }
});

document.addEventListener('click', (event) => {
  if (!document.querySelector('.search-area').contains(event.target)) $('name-list').hidden = true;
});

$('search-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const query = $('name-search').value.trim();
  if (!normalize(query)) {
    $('search-status').textContent = '이름을 입력해 주세요.';
    $('name-search').focus();
    return;
  }
  const exact = normalizedNames.get(normalize(query));
  const filtered = renderSuggestions(query);
  if (exact) { openRecord(exact); return; }
  if (filtered.length === 1) { openRecord(filtered[0]); return; }
  if (filtered.length > 1) {
    $('search-status').textContent = '찾을 이름을 선택해 주세요.';
    $('name-list').querySelector('button')?.focus();
    return;
  }
  $('error-query').textContent = '“' + query + '”';
  $('error-dialog').showModal();
  sound.effect('error', 0.18, 1800);
  interference();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    sound.music.pause();
    Object.values(sound.effects).forEach((effect) => effect.pause());
  } else if (sound.active) sound.playMusic();
});
window.addEventListener('pagehide', () => {
  sound.music.pause();
  Object.values(sound.effects).forEach((effect) => effect.pause());
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted && sound.active) sound.playMusic();
});

