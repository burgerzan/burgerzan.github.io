/* Общая проверка макета: растровые data URL, без SVG/HTML и внешних запросов. */
(() => {
  'use strict';
  const number = (v, min, max, fallback) => Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
  function validate(raw) {
    if (!raw || raw.version !== 1 || !Array.isArray(raw.items) || raw.items.length > 30) throw new Error('Ожидается макет версии 1, не более 30 картинок.');
    let size = 0;
    const bg = raw.background || {};
    const color = (v, fallback) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
    const background = {
      type: ['original', 'solid', 'gradient', 'animated'].includes(bg.type) ? bg.type : 'original',
      top: color(bg.top, '#d97575'), bottom: color(bg.bottom, '#ffffff'),
      angle: number(bg.angle, 0, 360, 180), speed: number(bg.speed, 3, 60, 15)
    };
    return { version: 1, background, items: raw.items.map((item, i) => {
      if (!item || typeof item.src !== 'string' || !/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/.test(item.src)) throw new Error('Разрешены только PNG, JPEG, GIF и WebP.');
      size += item.src.length;
      if (size > 16000000) throw new Error('Макет слишком большой: максимум примерно 12 МБ изображений.');
      const pos = (v = {}) => ({ x: number(v.x, 0, 100, 10), y: number(v.y, 0, 95, 10), width: number(v.width, 4, 70, 20), angle: number(v.angle, -180, 180, 0), opacity: number(v.opacity, 0, 1, 1), layer: v.layer === 'back' ? 'back' : 'front' });
      return { id: String(i), name: String(item.name || 'Картинка').slice(0, 80), src: item.src, ...(item.anchor === 'copyright' ? { anchor: 'copyright' } : {}), desktop: pos(item.desktop), mobile: pos(item.mobile) };
    }) };
  }
  function render(layer, model, mode) {
    const body = layer.ownerDocument.body, bg = model.background || { type: 'original' };
    body.dataset.background = bg.type;
    body.style.setProperty('--scene-top', bg.top || '#d97575');
    body.style.setProperty('--scene-bottom', bg.bottom || '#ffffff');
    body.style.setProperty('--scene-angle', (bg.angle ?? 180) + 'deg');
    body.style.setProperty('--scene-speed', (bg.speed ?? 15) + 's');
    layer.replaceChildren();
    model.items.forEach(item => {
      const img = document.createElement('img');
      const p = item[mode];
      img.src = item.src; img.alt = ''; img.draggable = false; img.className = 'decoration'; img.dataset.id = item.id;
      Object.assign(img.style, { left: p.x + '%', top: p.y + '%', width: p.width + '%', transform: `rotate(${p.angle}deg)`, opacity: p.opacity ?? 1, zIndex: p.layer === 'back' ? 0 : 2 });
      layer.append(img);
      if (item.anchor === 'copyright') img.dataset.anchor = 'copyright';
    });
    alignCopyright(layer);
  }
  // Follow the actual footer, including changes after fonts, links or counter load.
  function alignCopyright(layer) {
    const footer = layer.ownerDocument.getElementById('footer-text');
    if (!footer) return;
    const board = layer.getBoundingClientRect(), target = footer.getBoundingClientRect();
    layer.querySelectorAll('[data-anchor="copyright"]').forEach(img => {
      img.style.top = (target.top + target.height / 2 - board.top - img.getBoundingClientRect().height / 2) + 'px';
    });
  }
  /* Звуки: играют только после нажатия, поэтому браузер не спрашивает разрешений. */
  const PET_SOUNDS = { 'V2': 'squeak', 'Minos Prime': 'squish' };
  // Каждое поглаживание даёт +1, каждую секунду накопленное убывает на HEAT_LOSS.
  // Взрыв наступает от частых нажатий или если гладить без перерыва LONG_PETTING мс.
  const HEAT_TO_EXPLODE = 8;
  const HEAT_LOSS = 2.5;
  const LONG_PETTING = 60000;
  const PET_BREAK = 3000; // пауза в мс, после которой минута начинается заново
  const EXPLOSION_TIME = 1300; // как у .pet-explosion в design.css
  const sounds = {};
  let audio = null;
  function preloadSounds() {
    [...Object.values(PET_SOUNDS), 'explosion'].forEach(name => {
      sounds[name] = fetch(`assets/sounds/${name}.mp3`)
        .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); });
      sounds[name].catch(() => console.warn('Звук недоступен:', name));
    });
    new Image().src = 'assets/explosion.png';
  }
  function unlockAudio() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    if (!audio) {
      audio = new Context();
      Object.keys(sounds).forEach(name => {
        sounds[name] = sounds[name].then(data => new Promise((ok, fail) => audio.decodeAudioData(data, ok, fail)));
        sounds[name].catch(() => {});
      });
    }
    if (audio.state !== 'running') audio.resume().catch(() => {});
  }
  function playSound(name, volume, rate) {
    if (!audio || !sounds[name]) return;
    sounds[name].then(buffer => {
      const source = audio.createBufferSource(), gain = audio.createGain();
      source.buffer = buffer; source.playbackRate.value = rate; gain.gain.value = volume;
      source.connect(gain).connect(audio.destination);
      source.start();
    }).catch(() => {});
  }
  // Live-page interaction only: the editor keeps its ordinary draggable images.
  function enablePetting(layer, model) {
    const targets = model.items.filter(item => /^(v2-v2-ultrakill|minos-prime-plush)/i.test(item.name));
    targets.forEach(item => {
      const img = Array.from(layer.querySelectorAll('.decoration')).find(el => el.dataset.id === item.id);
      if (!img) return;
      const name = item.name.startsWith('v2-') ? 'V2' : 'Minos Prime';
      img.classList.add('pet-target');
      img.setAttribute('role', 'button');
      img.setAttribute('tabindex', '0');
      img.setAttribute('aria-label', 'Погладить ' + name);
      let timer, hand, heat = 0, lastPet = 0, petStart = 0, exploding = false;
      const stop = () => {
        clearTimeout(timer);
        hand?.remove();
        img.classList.remove('is-petted');
      };
      const explode = () => {
        exploding = true; heat = 0; lastPet = 0;
        stop();
        const boom = document.createElement('div'), width = img.offsetWidth * 2.2, height = width * 1.5;
        boom.className = 'pet-explosion';
        boom.setAttribute('aria-hidden', 'true');
        Object.assign(boom.style, {
          left: (img.offsetLeft + img.offsetWidth / 2 - width / 2) + 'px',
          top: (img.offsetTop + img.offsetHeight / 2 - height * 0.55) + 'px',
          width: width + 'px', height: height + 'px'
        });
        layer.append(boom);
        playSound('explosion', 0.6, 0.92 + Math.random() * 0.16);
        setTimeout(() => img.classList.add('is-exploded'), 230);
        setTimeout(() => {
          boom.remove();
          img.classList.remove('is-exploded');
          img.classList.add('is-back');
        }, EXPLOSION_TIME + 300);
        setTimeout(() => { img.classList.remove('is-back'); exploding = false; }, EXPLOSION_TIME + 700);
      };
      const pet = () => {
        if (exploding) return;
        unlockAudio();
        const now = Date.now();
        heat = Math.max(0, heat - (now - lastPet) / 1000 * HEAT_LOSS) + 1;
        if (now - lastPet > PET_BREAK) petStart = now;
        lastPet = now;
        if (heat >= HEAT_TO_EXPLODE || now - petStart >= LONG_PETTING) { explode(); return; }
        playSound(PET_SOUNDS[name], 0.55, 0.95 + Math.random() * 0.1);
        stop();
        hand = document.createElement('img');
        hand.className = 'pet-hand';
        hand.src = 'petpet-transparent.gif';
        hand.alt = ''; hand.draggable = false;
        hand.setAttribute('aria-hidden', 'true');
        // Coordinates use the same stable board as the original GIF.
        Object.assign(hand.style, {
          left: (img.offsetLeft - img.offsetWidth * 0.05) + 'px',
          top: (img.offsetTop - img.offsetWidth * 0.40) + 'px',
          width: (img.offsetWidth * 1.1) + 'px',
          transform: name === 'Minos Prime' ? 'scaleX(-1)' : 'none'
        });
        hand.addEventListener('error', stop, { once: true });
        layer.append(hand);
        img.classList.add('is-petted');
        timer = setTimeout(stop, 500);
      };
      img.addEventListener('click', pet);
      img.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (!event.repeat) pet();
        }
      });
    });
  }
  window.Decorations = { validate, render };
  // The workshop uses this API for its iframe, not for decorating its own controls.
  if (!document.getElementById('app')) return;
  const layer = document.createElement('div'); layer.className = 'decoration-layer'; document.body.append(layer);
  window.decorationLayer = layer;
  if (new URLSearchParams(location.search).has('layout-preview') && window.parent !== window) return;
  preloadSounds();
  fetch('decorations.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('Не загружен макет'); return r.json(); }).then(raw => {
    const model = validate(raw);
    const draw = () => {
      render(layer, model, innerWidth <= 600 ? 'mobile' : 'desktop');
      enablePetting(layer, model);
    };
    draw();
    // Перерисовка только при смене макета: на телефоне resize срабатывает и при прокрутке.
    const narrow = window.matchMedia('(max-width: 600px)');
    let wasNarrow = narrow.matches;
    window.addEventListener('resize', () => {
      if (narrow.matches !== wasNarrow) { wasNarrow = narrow.matches; draw(); }
      else alignCopyright(layer);
    });
    layer.addEventListener('load', () => alignCopyright(layer), true);
    const observer = new ResizeObserver(() => alignCopyright(layer));
    document.querySelectorAll('.page, .visitor-counter, .footer').forEach(el => observer.observe(el));
    document.fonts.ready.then(() => alignCopyright(layer));
  }).catch(e => console.warn('Декор:', e.message));
})();
