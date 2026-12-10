import {
  getPlaylists,
  createPlaylist,
  addTrackToPlaylist,
  removeTrackFromPlaylist,
  deletePlaylist
} from './playlistStore.js';
import { DeckFX } from './deckFx.js';
import { DeckVisualizer } from './deckVisualizer.js';
import { DeckSyncController } from './deckSync.js';

// --- 1. NAVEGACIÓN DE PESTAÑAS FRANBEATS ---
const tabButtons = document.querySelectorAll('.tab-btn');
const tabPanels = document.querySelectorAll('.tab-panel');

function activateTab(targetTab) {
  if (!targetTab) return;
  tabButtons.forEach((b) => b.classList.toggle('active', b.dataset.tab === targetTab));
  tabPanels.forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${targetTab}`);
  });
}

tabButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    activateTab(btn.dataset.tab);
  });
});

// --- 2. MOTOR DE AUDIO WEB AUDIO API + MIXER CENTRAL + FX + VISUALIZER ---
let audioCtx = null;
let crossfaderNode = null;
let masterGain = null;
let catalogTracks = [];

const decks = {
  A: {
    audio: null,
    source: null,
    gainNode: null,
    filters: {},
    fx: null,
    visual: null,
    isPlaying: false,
    url: '',
    bpm: 128
  },
  B: {
    audio: null,
    source: null,
    gainNode: null,
    filters: {},
    fx: null,
    visual: null,
    isPlaying: false,
    url: '',
    bpm: 128
  }
};

function updateDeckRateDisplay(key, rate) {
  const deck = decks[key];
  const lower = key.toLowerCase();
  if (!deck) return;

  const bpmEl = document.getElementById(`deck-${lower}-bpm`);
  if (bpmEl && deck.bpm) {
    const effectiveBpm = (deck.bpm * rate).toFixed(1);
    bpmEl.textContent = `${effectiveBpm} BPM`;
  }

  const pitchValEl = document.getElementById(`pitch-val-${lower}`);
  if (pitchValEl) {
    const pct = (rate - 1) * 100;
    pitchValEl.textContent = pct > 0 ? `+${pct.toFixed(1)}%` : `${pct.toFixed(1)}%`;
  }
}

function initAudio() {
  if (audioCtx) return;

  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  crossfaderNode = audioCtx.createGain();
  masterGain = audioCtx.createGain();
  masterGain.gain.value = Number(document.getElementById('master-vol')?.value ?? 0.9);

  crossfaderNode.connect(masterGain);
  masterGain.connect(audioCtx.destination);

  initDeckNode('A');
  initDeckNode('B');
  updateCrossfader(Number(document.getElementById('crossfader')?.value ?? 0));
}

function initDeckNode(id) {
  const deck = decks[id];
  const lower = id.toLowerCase();

  deck.audio = new Audio();
  deck.audio.crossOrigin = 'anonymous';
  deck.audio.loop = true;

  setupDeckTimeline(id);

  deck.source = audioCtx.createMediaElementSource(deck.audio);
  deck.gainNode = audioCtx.createGain();
  deck.gainNode.gain.value = Number(document.getElementById(`vol-${lower}`)?.value ?? 0.8);

  // Ecualizador de 3 bandas en el canal del mixer
  deck.filters.high = audioCtx.createBiquadFilter();
  deck.filters.high.type = 'highshelf';
  deck.filters.high.frequency.setValueAtTime(3000, audioCtx.currentTime);

  deck.filters.mid = audioCtx.createBiquadFilter();
  deck.filters.mid.type = 'peaking';
  deck.filters.mid.Q.setValueAtTime(1, audioCtx.currentTime);
  deck.filters.mid.frequency.setValueAtTime(1000, audioCtx.currentTime);

  deck.filters.low = audioCtx.createBiquadFilter();
  deck.filters.low.type = 'lowshelf';
  deck.filters.low.frequency.setValueAtTime(300, audioCtx.currentTime);

  const eqOut = audioCtx.createGain();
  deck.source.connect(deck.filters.high);
  deck.filters.high.connect(deck.filters.mid);
  deck.filters.mid.connect(deck.filters.low);
  deck.filters.low.connect(eqOut);

  // Rack de FX estilo VST por deck -> fader de canal -> crossfader común
  deck.fx = new DeckFX(audioCtx, eqOut, deck.gainNode);
  deck.gainNode.connect(crossfaderNode);

  // Espectrómetro y forma de onda estilo Traktor
  const canvasEl = document.getElementById(`canvas-deck-${lower}`);
  if (canvasEl) {
    deck.visual = new DeckVisualizer(audioCtx, deck.fx.output, canvasEl, deck.audio);
  }
}

// --- 3. SINCRONIZACIÓN (SYNC, FASE & NUDGE) ---
const syncController = new DeckSyncController(
  {
    audio: {
      get playbackRate() {
        return decks.A.audio?.playbackRate || 1;
      },
      set playbackRate(v) {
        if (decks.A.audio) decks.A.audio.playbackRate = v;
      },
      get currentTime() {
        return decks.A.audio?.currentTime || 0;
      },
      set currentTime(v) {
        if (decks.A.audio) decks.A.audio.currentTime = v;
      },
      get duration() {
        return decks.A.audio?.duration;
      }
    },
    getBpm: () => decks.A.bpm || 128,
    onRateChange: (key, rate) => updateDeckRateDisplay(key, rate)
  },
  {
    audio: {
      get playbackRate() {
        return decks.B.audio?.playbackRate || 1;
      },
      set playbackRate(v) {
        if (decks.B.audio) decks.B.audio.playbackRate = v;
      },
      get currentTime() {
        return decks.B.audio?.currentTime || 0;
      },
      set currentTime(v) {
        if (decks.B.audio) decks.B.audio.currentTime = v;
      },
      get duration() {
        return decks.B.audio?.duration;
      }
    },
    getBpm: () => decks.B.bpm || 128,
    onRateChange: (key, rate) => updateDeckRateDisplay(key, rate)
  }
);

function bindSyncControls() {
  const btnSync = document.getElementById('btn-sync');
  const masterSelect = document.getElementById('sync-master');

  if (masterSelect) {
    syncController.setMaster(masterSelect.value);
    masterSelect.addEventListener('change', (e) => {
      syncController.setMaster(e.target.value);
    });
  }

  if (btnSync) {
    btnSync.addEventListener('click', () => {
      initAudio();
      const active = syncController.toggleSync();
      btnSync.textContent = active ? 'SYNC ON' : 'SYNC OFF';
      btnSync.classList.toggle('active', active);
    });
  }

  document.getElementById('btn-nudge-a-minus')?.addEventListener('click', () => syncController.nudge('A', -0.015));
  document.getElementById('btn-nudge-a-plus')?.addEventListener('click', () => syncController.nudge('A', 0.015));
  document.getElementById('btn-nudge-b-minus')?.addEventListener('click', () => syncController.nudge('B', -0.015));
  document.getElementById('btn-nudge-b-plus')?.addEventListener('click', () => syncController.nudge('B', 0.015));
}

// --- 4. TRANSPORTE, JOG, TIMELINE, PITCH Y MIXER ---
function togglePlay(id) {
  initAudio();
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }

  const deck = decks[id];
  const otherId = id === 'A' ? 'B' : 'A';
  const otherDeck = decks[otherId];
  const jog = document.getElementById(`jog-${id.toLowerCase()}`);

  if (!deck.url) {
    mostrarNotificacionFlotante(`El Deck ${id} no tiene pista cargada.`);
    return;
  }

  if (!deck.isPlaying) {
    if (syncController.syncEnabled && otherDeck?.isPlaying && otherDeck.url) {
      syncController.applySync();
      syncController.alignPhase();
    }

    const playPromise = deck.audio.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          deck.isPlaying = true;
          if (jog) {
            jog.classList.add('spinning');
            jog.style.animation = 'rotateJog 2s linear infinite';
          }
        })
        .catch((error) => {
          console.error('Error al reproducir audio:', error);
        });
    }
  } else {
    deck.audio.pause();
    deck.isPlaying = false;
    if (jog) {
      jog.classList.remove('spinning');
      jog.style.animation = 'none';
    }
  }
}

function resetCue(id) {
  const deck = decks[id];
  const jog = document.getElementById(`jog-${id.toLowerCase()}`);

  if (deck.audio && deck.url) {
    deck.audio.currentTime = 0;
    if (!deck.isPlaying && jog) {
      jog.classList.remove('spinning');
      jog.style.animation = 'none';
    }
  }
}

function updateCrossfader(value) {
  if (!crossfaderNode || !audioCtx) return;
  const x = parseFloat(value); // -1 (A) a +1 (B)
  const norm = (x + 1) / 2; // 0 a 1
  const gainA = Math.cos(norm * 0.5 * Math.PI);
  const gainB = Math.cos((1 - norm) * 0.5 * Math.PI);

  if (decks.A.gainNode) decks.A.gainNode.gain.setValueAtTime(gainA, audioCtx.currentTime);
  if (decks.B.gainNode) decks.B.gainNode.gain.setValueAtTime(gainB, audioCtx.currentTime);
}

function setupJogWheelInteraction(id) {
  const jog = document.getElementById(`jog-${id.toLowerCase()}`);
  if (!jog) return;

  let isDragging = false;
  let startX = 0;
  jog.style.cursor = 'grab';

  jog.addEventListener('mousedown', (e) => {
    isDragging = true;
    startX = e.clientX;
    jog.style.cursor = 'grabbing';
  });

  window.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    const deck = decks[id];
    if (deck && deck.audio && !Number.isNaN(deck.audio.duration) && deck.url) {
      const deltaX = e.clientX - startX;
      deck.audio.currentTime = Math.max(0, Math.min(deck.audio.duration, deck.audio.currentTime + deltaX * 0.05));
    }
    startX = e.clientX;
  });

  window.addEventListener('mouseup', () => {
    if (isDragging) {
      isDragging = false;
      jog.style.cursor = 'grab';
    }
  });
}

function setupDeckTimeline(id) {
  const deck = decks[id];
  const lower = id.toLowerCase();
  if (!deck || !deck.audio) return;

  deck.audio.addEventListener('timeupdate', () => {
    const progressEl = document.getElementById(`progress-${lower}`);
    if (!progressEl) return;
    if (deck.audio.duration && !Number.isNaN(deck.audio.duration)) {
      const porcentaje = (deck.audio.currentTime / deck.audio.duration) * 100;
      progressEl.style.width = `${porcentaje}%`;
    } else {
      progressEl.style.width = '0%';
    }
  });

  const timelineEl = document.getElementById(`timeline-${lower}`);
  if (timelineEl) {
    timelineEl.addEventListener('click', (event) => {
      if (!deck.url || !deck.audio.duration || Number.isNaN(deck.audio.duration)) return;
      const rect = timelineEl.getBoundingClientRect();
      const porcentaje = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
      deck.audio.currentTime = porcentaje * deck.audio.duration;
    });
  }
}

function cambiarPitch(id, valor) {
  initAudio();
  const deck = decks[id];
  if (!deck || !deck.audio) return;

  const valNum = parseFloat(valor);
  const rate = 1.0 + valNum;
  deck.audio.playbackRate = rate;
  updateDeckRateDisplay(id, rate);

  if (syncController.syncEnabled) {
    syncController.applySync();
  }
}

function setupRotaryKnobs() {
  document.querySelectorAll('.eq-knob').forEach((knob) => {
    const updateRotation = () => {
      const min = parseFloat(knob.min) || -12;
      const max = parseFloat(knob.max) || 12;
      const val = parseFloat(knob.value) || 0;
      const ratio = (val - min) / (max - min);
      const deg = -135 + ratio * 270;
      knob.style.setProperty('--angle', `${deg}deg`);
    };

    let dragging = false;
    let startY = 0;
    let startVal = 0;

    knob.addEventListener('mousedown', (e) => {
      e.preventDefault();
      dragging = true;
      startY = e.clientY;
      startVal = parseFloat(knob.value) || 0;
    });

    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const min = parseFloat(knob.min) || -12;
      const max = parseFloat(knob.max) || 12;
      const deltaY = startY - e.clientY;
      const nextVal = Math.max(min, Math.min(max, startVal + deltaY * 0.2));
      knob.value = nextVal.toFixed(1);
      knob.dispatchEvent(new Event('input', { bubbles: true }));
    });

    window.addEventListener('mouseup', () => {
      dragging = false;
    });

    knob.addEventListener('dblclick', () => {
      knob.value = 0;
      knob.dispatchEvent(new Event('input', { bubbles: true }));
    });

    knob.addEventListener('input', updateRotation);
    updateRotation();
  });
}

function bindDeckFxControls(id) {
  const lower = id.toLowerCase();

  document.getElementById(`fx-${lower}-on`)?.addEventListener('change', (e) => {
    initAudio();
    decks[id].fx?.setEnabled(e.target.checked);
  });

  document.getElementById(`fx-${lower}-type`)?.addEventListener('change', (e) => {
    initAudio();
    decks[id].fx?.setEffect(e.target.value);
  });

  document.getElementById(`fx-${lower}-mix`)?.addEventListener('input', (e) => {
    initAudio();
    decks[id].fx?.setMix(Number(e.target.value));
  });

  document.getElementById(`fx-${lower}-param`)?.addEventListener('input', (e) => {
    initAudio();
    const val = Number(e.target.value);
    const fx = decks[id].fx;
    if (!fx) return;
    if (fx.effectType === 'filter') {
      fx.setFilterParams({ frequency: 120 + val * 8000 });
    } else if (fx.effectType === 'delay') {
      fx.setDelayParams({ time: 0.08 + val * 0.7, feedback: 0.2 + val * 0.5 });
    } else if (fx.effectType === 'drive') {
      fx.setDriveAmount(val * 90);
    }
  });
}

// --- 5. CARGA DE PISTAS EN LOS DECKS ---
function cargarPistaEnDeck(idDeck, urlAudio, titulo, bpm = 128) {
  initAudio();
  const deck = decks[idDeck];
  const lower = idDeck.toLowerCase();
  if (!deck) return;

  if (deck.isPlaying) {
    deck.audio.pause();
    deck.isPlaying = false;
    const jog = document.getElementById(`jog-${lower}`);
    if (jog) {
      jog.classList.remove('spinning');
      jog.style.animation = 'none';
    }
  }

  deck.url = urlAudio;
  deck.bpm = Number(bpm) || 128;
  deck.audio.src = urlAudio;
  deck.audio.playbackRate = 1.0;
  deck.audio.load();

  const titleEl = document.getElementById(`deck-${lower}-title`);
  const bpmEl = document.getElementById(`deck-${lower}-bpm`);
  const pitchSlider = document.getElementById(`pitch-${lower}`);
  const pitchValEl = document.getElementById(`pitch-val-${lower}`);

  if (titleEl) titleEl.textContent = titulo;
  if (bpmEl) bpmEl.textContent = `${deck.bpm} BPM`;
  if (pitchSlider) pitchSlider.value = 0;
  if (pitchValEl) pitchValEl.textContent = '0.0%';

  if (syncController.syncEnabled) {
    syncController.applySync();
  }

  mostrarNotificacionFlotante(`Pista "${titulo}" cargada en el Deck ${idDeck}.`);

  if (deck.visual) {
    deck.visual.loadWaveformFromUrl(urlAudio).catch((err) => {
      console.warn('No se pudo cargar la forma de onda previa:', err);
    });
  }
}

function mostrarNotificacionFlotante(mensaje) {
  let toast = document.getElementById('cloudbeat-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'cloudbeat-toast';
    toast.style.cssText = `
      position: fixed;
      bottom: 25px;
      right: 25px;
      background: #131722;
      color: #48deff;
      border: 2px solid #48deff;
      padding: 12px 20px;
      border-radius: 8px;
      font-size: 0.9rem;
      font-weight: bold;
      box-shadow: 0 4px 20px rgba(0,0,0,0.6);
      z-index: 9999;
      transition: opacity 0.3s ease;
    `;
    document.body.appendChild(toast);
  }

  toast.innerText = mensaje;
  toast.style.opacity = '1';

  window.setTimeout(() => {
    toast.style.opacity = '0';
  }, 3000);
}

// --- 6. SHOWCASE PESTAÑA PROGRAMAS (ESTILO OSC/PILOT) ---
const programasSlides = [
  {
    kicker: 'FRANBEATS AUDIO TOOLS',
    title: 'AKAI FIRE FOR TRAKTOR',
    subtitle:
      'Programa puente exclusivo desarrollado por Franbeats para controlar Native Instruments Traktor Pro con el controlador Akai Fire: mapeo MIDI bidireccional, feedback LED en pads y control directo de decks y FX.',
    ctaText: 'DESCARGAR EN GITHUB',
    ctaUrl: 'https://github.com/franbeats',
    targetTab: null,
    image: './akai-fire-traktor.png'
  },
  {
    kicker: 'WEB AUDIO DJ ENGINE',
    title: 'CLOUDBEAT DJ STUDIO',
    subtitle:
      'Cabina DJ interactiva en el navegador con doble deck, sincronización de BPM y fase, EQ de 3 bandas, rack FX y catálogo en la nube para mezclar al instante.',
    ctaText: 'IR A MEZCLAR',
    ctaUrl: '#tab-cloudbeat',
    targetTab: 'cloudbeat',
    image: './cloudbeat-preview.jpg'
  }
];

function initProgramasShowcase() {
  const prevBtn = document.getElementById('prog-prev');
  const nextBtn = document.getElementById('prog-next');
  const dots = document.querySelectorAll('#prog-dots .dot');
  if (!prevBtn || !nextBtn) return;

  let currentIndex = 0;

  const renderSlide = (index) => {
    currentIndex = (index + programasSlides.length) % programasSlides.length;
    const item = programasSlides[currentIndex];

    const kickerEl = document.getElementById('prog-kicker');
    const titleEl = document.getElementById('prog-title');
    const subEl = document.getElementById('prog-subtitle');
    const ctaEl = document.getElementById('prog-cta');
    const imgEl = document.getElementById('prog-image');
    const mockEl = document.getElementById('prog-fallback-mock');

    if (kickerEl) kickerEl.textContent = item.kicker;
    if (titleEl) titleEl.textContent = item.title;
    if (subEl) subEl.textContent = item.subtitle;
    if (ctaEl) {
      ctaEl.textContent = item.ctaText;
      ctaEl.href = item.ctaUrl;

      if (item.targetTab) {
        ctaEl.removeAttribute('target');
        ctaEl.removeAttribute('rel');
        ctaEl.onclick = (e) => {
          e.preventDefault();
          activateTab(item.targetTab);
        };
      } else {
        ctaEl.setAttribute('target', '_blank');
        ctaEl.setAttribute('rel', 'noopener noreferrer');
        ctaEl.onclick = null;
      }
    }
    if (imgEl) {
      imgEl.style.display = 'block';
      if (mockEl) mockEl.style.display = 'none';
      imgEl.src = item.image;
    }

    dots.forEach((dot, idx) => dot.classList.toggle('active', idx === currentIndex));
  };

  prevBtn.addEventListener('click', () => renderSlide(currentIndex - 1));
  nextBtn.addEventListener('click', () => renderSlide(currentIndex + 1));
  dots.forEach((dot) => {
    dot.addEventListener('click', () => renderSlide(Number(dot.dataset.index) || 0));
  });
}

// --- 7. DISCOGRAFÍA FRANBEATS (MÁS RECIENTE ARRIBA -> MÁS ANTIGUO ABAJO) ---
const originalReleasesFranbeats = [
  {
    titulo: 'Nous Voyageons (Extended Mix)',
    alias: 'Franbeats',
    anio: 2026,
    fecha: '2026-03-30',
    sello: 'Addictive Sounds · Ones To Watch Volume 31',
    genero: 'Melodic House & Techno | Melodic House · 122 BPM · F Min · 6:19',
    cover: './covers/nous-voyageons.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/intl-es/track/1arQTf5B4JZRtr3mSv9YNG?si=b43dd11d2661400f',
    buyUrl: 'https://www.beatport.com/es/track/nous-voyageons/27071237',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Gaia',
    alias: 'Franbeats',
    anio: 2025,
    fecha: '2025-03-27',
    sello: 'Progressive Vibes Light · PVM1027L',
    genero: 'Progressive House · 121 BPM · B Min',
    cover: './covers/gaia.jpg',
    tracks: [
      'Gaia Extended Mix (121 BPM · B Min · 7:17)',
      'Gaia Radio Edit (121 BPM · B Min · 3:51)'
    ],
    spotifyUrl: 'https://open.spotify.com/intl-es/album/0c4JmbKDayz4Rwf6wJvRhk?si=LrtEcDAYQdeAEgRYz6hQWQ',
    buyUrl: 'https://www.beatport.com/es/release/gaia/4975350',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Twin Souls',
    alias: 'Franbeats',
    anio: 2023,
    fecha: '2023-06-30',
    sello: '925 Music · 925MSC077',
    genero: 'Organic House / Electronica / Deep House · 123 BPM · Bb Maj',
    cover: './covers/twin-souls.jpg',
    tracks: [
      'Twin Souls Original Mix (Organic House · 123 BPM · Bb Maj · 3:41)',
      'Twin Souls Original Mix (Electronica · 123 BPM · Bb Maj · 6:59)',
      'Twin Souls Instrumental Mix (Deep House · 123 BPM · Bb Maj · 6:59)'
    ],
    spotifyUrl: 'https://open.spotify.com/intl-es/album/3R5KOzEZPlLflve2GKwBzF?si=f5wzzIOHRZutpkIGyDGQLw',
    buyUrl: 'https://www.beatport.com/es/release/twin-souls/4163277',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Particulas (Particulas EP)',
    alias: 'Francisco Efebes',
    anio: 2022,
    fecha: '2022-06-17',
    sello: '925 Music · 925MSC051',
    genero: 'Deep House / Organic House',
    cover: './covers/particulas-ep.jpg',
    tracks: [
      'Particulas Original Mix (122 BPM · A Maj · 6:45)',
      'Particulas Radio Mix (122 BPM · A Maj · 3:03)',
      'Sunset on Ibiza Original Mix (120 BPM · E Maj · 6:21)',
      'Sunset on Ibiza Radio Mix (120 BPM · E Maj · 3:11)'
    ],
    spotifyUrl: 'https://open.spotify.com/intl-es/album/54YY2D4PCbaGcprQAxrIac?si=ImSkaBVrT9WbPTgcPAEGiA',
    buyUrl: 'https://www.beatport.com/es/release/particulas/3744840',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Quasar',
    alias: 'Francisco Efebes',
    anio: 2021,
    fecha: '2021-10-31',
    sello: 'Purple Sun Records · PSR349',
    genero: 'Minimal / Deep Tech · 121 BPM',
    cover: './covers/quasar.jpg',
    tracks: [
      'Quasar Original Mix (121 BPM · Eb Maj · 6:16)',
      'Pulsar Original Mix (121 BPM · A Min · 8:31)'
    ],
    spotifyUrl: 'https://open.spotify.com/intl-es/album/30q3EMx6utFv1gbkcu7LMU?si=pBOwMCwvRwefOmntb-GsRA',
    buyUrl: 'https://www.beatport.com/es/release/quasar/3546464',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Enigma',
    alias: 'Franbeats',
    anio: 2017,
    fecha: '2017-11-27',
    sello: 'Baroque Records · Progressive 2017, Vol. 2',
    genero: 'Progressive · 7:15',
    cover: './covers/enigma.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/',
    buyUrl: 'https://www.beatport.com/',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Emily (Original Mix)',
    alias: 'Franbeats',
    anio: 2017,
    fecha: '2017-11-27',
    sello: 'Itzamna Recordings (Istmo) · ITZ188',
    genero: 'Deep House · 76 BPM · Ab Maj · 7:58',
    cover: './covers/emily.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/intl-es/album/41ZVD8ihDDWrc4af788ajg?si=8GasWtIKSlqh2sgfKA9N9A',
    buyUrl: 'https://www.beatport.com/es/release/emily/2158267',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'VoGage (Original Mix)',
    alias: 'Franbeats',
    anio: 2014,
    fecha: '2014-05-26',
    sello: 'Mistique Music · Mistique Collection Vol. 19',
    genero: 'Progressive House · 127 BPM · Ab Min · 7:48',
    cover: './covers/vogage.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/intl-es/track/2cm4CzBCjYUXCHtJo07wa3?si=d827bfd1ca8541b7',
    buyUrl: 'https://www.beatport.com/es/track/vogage/5339954',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Parallel Dimensions (Original Mix)',
    alias: 'Franbeats',
    anio: 2013,
    fecha: '2013-10-21',
    sello: 'Outta Limits · Frame By Frame 2013 Vol. 1',
    genero: 'Electronica · 88 BPM · B Min · 3:05',
    cover: './covers/parallel-dimensions.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/intl-es/track/3FhldHZaAbscBrb77kHcl1?si=38dfad10db0e4da5',
    buyUrl: 'https://www.beatport.com/es/track/parallel-dimensions/4820109',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Under The Fluence',
    alias: 'Franbeats',
    anio: 2013,
    fecha: '2013-09-23',
    sello: 'Mistique Music · MIST394',
    genero: 'Progressive House',
    cover: './covers/under-the-fluence.jpg',
    tracks: [
      'Under The Fluence Original Mix (127 BPM · Bb Maj · 7:54)',
      'Another Day Original Mix (125 BPM · D Min · 7:32)'
    ],
    spotifyUrl: 'https://open.spotify.com/intl-es/album/3squvriFI8XyLYGR3JPFhR?si=H7AcivEwQruM5QHVxdw4ew',
    buyUrl: 'https://www.beatport.com/es/release/under-the-fluence/1153492',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Heaven (Original Mix)',
    alias: 'Franbeats',
    anio: 2013,
    fecha: '2013-07-11',
    sello: 'Progressive House World',
    genero: 'Progressive House · 127 BPM · Db Min · 7:07',
    cover: './covers/heaven.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/intl-es/track/2w5OajAcdVqf7SUzbXlTNP?si=de1c71f2444845ca',
    buyUrl: 'https://www.beatport.com/es/release/phw-and-friends-003/1116498',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Love Lost',
    alias: 'Franbeats',
    anio: 2013,
    fecha: '2013-05-13',
    sello: 'Sudam Recordings · SDM024',
    genero: 'Progressive House',
    cover: './covers/love-lost.jpg',
    tracks: [
      'Love Lost Original Mix (82 BPM · Gb Min · 8:31)',
      'Love Lost Kintar Remix — Kintar (124 BPM · Gb Maj · 8:23)',
      'Love Lost Santiago Garcia & Dark Soul Project Remix — Santiago Garcia, Dark Soul Project (123 BPM · Gb Min · 7:56)',
      'Love Lost Oleg B Remix — Oleg B (126 BPM · Gb Min · 9:22)'
    ],
    spotifyUrl: 'https://open.spotify.com/intl-es/album/4I0ne3MLXxefp3yJUeEceN?si=HDOWYF5GR2qGfbF2Ai8aQw',
    buyUrl: 'https://www.beatport.com/es/release/love-lost/1083151',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Day At The Beach - EP',
    alias: 'Franbeats (feat. Lucas Hache)',
    anio: 2012,
    fecha: '2012-11-28',
    sello: 'Conco Digital · CON017',
    genero: 'Dance / Electrónica / Progressive',
    cover: './covers/day-at-the-beach-ep.jpg',
    tracks: [
      'Day At The Beach (Original Mix) (5:58)',
      'Day At The Beach (Daniele De Marchi Remix) (7:33)',
      'Day At The Beach (Matt G Remix) (7:48)',
      'Enjoy the Moment (Original Mix) (7:27)'
    ],
    spotifyUrl: 'https://open.spotify.com/',
    buyUrl: 'https://www.beatport.com/',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Memories (Original Mix)',
    alias: 'Julius Beat, Franbeats',
    anio: 2012,
    fecha: '2012-11-05',
    sello: 'Black Hole Recordings · BH4960',
    genero: 'Trance (Main Floor) · 128 BPM · D# Maj · 6:54',
    cover: './covers/memories.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/album/3gIL44BCIsaXxv0BNyzuyf?si=MGhueClDS4eUsEFplLqhIg',
    buyUrl: 'https://www.beatport.com/es/release/memories/982175',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Pacific Blue',
    alias: 'Franbeats',
    anio: 2012,
    fecha: '2012-08-02',
    sello: 'Clinique Recordings · CLR005',
    genero: 'Progressive House',
    cover: './covers/pacific-blue.jpg',
    tracks: [
      'Pacific Blue Original Mix (127 BPM · C Maj · 7:48)',
      'Pacific Blue Demian Moreno Remix — Demian Moreno (124 BPM · C Maj · 7:36)',
      'Pacific Blue Viktor K Remix — Viktor K (127 BPM · A Min · 9:00)'
    ],
    spotifyUrl: 'https://open.spotify.com/',
    buyUrl: 'https://www.beatport.com/',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Circles EP',
    alias: 'Franbeats',
    anio: 2012,
    fecha: '2012-02-08',
    sello: 'OLD SQL Recordings · OLDSQL012',
    genero: 'Progressive House',
    cover: './covers/circles-ep.jpg',
    tracks: [
      'Circles Original Mix (126 BPM · A Min · 7:31)',
      'Roads Original Mix (128 BPM · F Min · 8:15)',
      'Connect Your Senses Original Mix (128 BPM · G Min · 7:03)'
    ],
    spotifyUrl: 'https://open.spotify.com/',
    buyUrl: 'https://www.beatport.com/',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Old Summer',
    alias: 'Franbeats',
    anio: 2011,
    fecha: '2011-05-27',
    sello: 'Discografía registrada en catálogo',
    genero: 'Electronic / Progressive',
    cover: './covers/old-summer.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/',
    buyUrl: 'https://www.beatport.com/',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'White Life (Original Mix)',
    alias: 'Franbeats',
    anio: 2011,
    fecha: '2011-02-14',
    sello: 'Discografía registrada en catálogo',
    genero: 'Electronic / Progressive',
    cover: './covers/white-life.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/',
    buyUrl: 'https://www.beatport.com/',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Delete Memory (Original Mix)',
    alias: 'Franbeats',
    anio: 2010,
    fecha: '2010-06-19',
    sello: 'Discografía registrada en catálogo',
    genero: 'Electronic / Progressive',
    cover: './covers/delete-memory.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/',
    buyUrl: 'https://www.beatport.com/',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Noche De Santiago EP',
    alias: 'Franbeats',
    anio: 2009,
    fecha: '2009-11-26',
    sello: 'Discografía registrada en catálogo',
    genero: 'Electronic / Progressive',
    cover: './covers/noche-de-santiago-ep.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/',
    buyUrl: 'https://www.beatport.com/',
    buyLabel: 'Comprar en Beatport'
  }
];

const remixesFranbeats = [
  {
    titulo: 'Mystic (Franbeats Remix)',
    alias: 'Vasiliy Goodkov — Franbeats Remix',
    anio: 2013,
    fecha: '2013-06-24',
    sello: 'Progressive House World',
    genero: 'Progressive House · 96 BPM · C Min · 6:14',
    cover: './covers/mystic-remix.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/',
    buyUrl: 'https://www.beatport.com/',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Decode My Mind (Franbeats Remix)',
    alias: 'Jennika, Air-Lines, Komma — Franbeats Remix',
    anio: 2013,
    fecha: '2013-02-01',
    sello: 'OLD SQL Recordings · 091',
    genero: 'Breaks / Breakbeat / UK Bass · 130 BPM · A Maj · 7:56',
    cover: './covers/decode-my-mind-remix.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/',
    buyUrl: 'https://www.beatport.com/',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Has Changed (Franbeats Remix)',
    alias: 'Demian Moreno — Franbeats Remix',
    anio: 2012,
    fecha: '2012-08-16',
    sello: 'Clinique Recordings',
    genero: 'Progressive House · 126 BPM · Gb Maj · 8:25',
    cover: './covers/has-changed-remix.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/',
    buyUrl: 'https://www.beatport.com/',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Elements (Franbeats Remix)',
    alias: 'Antra5t — Franbeats Remix',
    anio: 2012,
    fecha: '2012-08-09',
    sello: 'OLD SQL Recordings',
    genero: 'Progressive House · 128 BPM · Eb Maj · 7:24',
    cover: './covers/elements-remix.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/',
    buyUrl: 'https://www.beatport.com/',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'You Made Me Angry (Franbeats Remix)',
    alias: 'Fabio T. — Franbeats Remix',
    anio: 2011,
    fecha: '2011-09-17',
    sello: 'Insomniafm',
    genero: 'Techno (Peak Time / Driving) · 125 BPM · A Maj · 6:04',
    cover: './covers/you-made-me-angry-remix.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/',
    buyUrl: 'https://www.beatport.com/',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'Open Your Heart feat. Lucas Hache (Franbeats B Side Remix)',
    alias: 'Ivan Nikusev, MSZ, Lucas Hache — Franbeats Remix',
    anio: 2011,
    fecha: '2011-08-10',
    sello: 'Mistique Music',
    genero: 'Progressive House · 128 BPM · C Min · 8:13',
    cover: './covers/open-your-heart-remix.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/',
    buyUrl: 'https://www.beatport.com/',
    buyLabel: 'Comprar en Beatport'
  },
  {
    titulo: 'You Broke My Illusion (Franbeats Remix)',
    alias: 'Franbeats Remix',
    anio: 2010,
    fecha: '2010-06-10',
    sello: 'Discografía registrada en catálogo',
    genero: 'Electronic / Progressive',
    cover: './covers/you-broke-my-illusion-remix.jpg',
    tracks: [],
    spotifyUrl: 'https://open.spotify.com/',
    buyUrl: 'https://www.beatport.com/',
    buyLabel: 'Comprar en Beatport'
  }
];

function ordenarPorFechaDesc(items) {
  return [...items].sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
}

function crearTarjetaRelease(release) {
  const tracksHtml = Array.isArray(release.tracks) && release.tracks.length > 0
    ? `<ul class="release-tracks">${release.tracks.map((t) => `<li>${t}</li>`).join('')}</ul>`
    : '';

  const coverSrc = release.cover || './logo_cloudbeat.png';

  return `
    <article class="release-card">
      <div class="release-cover-wrap">
        <img
          src="${coverSrc}"
          alt="Portada de ${release.titulo}"
          class="release-cover"
          loading="lazy"
          onerror="this.onerror=null; this.src='./logo_cloudbeat.png'; this.classList.add('is-fallback');"
        />
        <span class="release-year-badge">${release.anio}</span>
      </div>
      <div class="release-body">
        <div class="release-header">
          <span class="release-date">${release.fecha}</span>
        </div>
        <h3 class="release-title">${release.titulo}</h3>
        <p class="release-artist">${release.alias}</p>
        <p class="release-label">${release.sello}</p>
        <p class="release-meta">${release.genero}</p>
        ${tracksHtml}
        <div class="release-actions">
          <a href="${release.spotifyUrl}" target="_blank" rel="noopener noreferrer" class="btn-listen">Escuchar</a>
          <a href="${release.buyUrl}" target="_blank" rel="noopener noreferrer" class="btn-buy">${release.buyLabel || 'Comprar'}</a>
        </div>
      </div>
    </article>
  `;
}

function renderDiscografia() {
  const originalsContainer = document.getElementById('originals-grid');
  const remixesContainer = document.getElementById('remixes-grid');

  if (originalsContainer) {
    originalsContainer.innerHTML = ordenarPorFechaDesc(originalReleasesFranbeats)
      .map(crearTarjetaRelease)
      .join('');
  }

  if (remixesContainer) {
    remixesContainer.innerHTML = ordenarPorFechaDesc(remixesFranbeats)
      .map(crearTarjetaRelease)
      .join('');
  }
}

// --- 7B. VIDEOS DE YOUTUBE FRANBEATS ---
const videosFranbeats = [
  {
    id: 'BvAvf78fZaw',
    start: 440,
    titulo: 'NEON VAULT 004 — SPECIAL GUEST FRANBEATS',
    anio: 2025,
    fecha: '2025-11-29',
    meta: 'Neon Vault - Claudio Ovalle · DJ Set',
    descripcion:
      'Set invitado de Franbeats para Neon Vault 004 con tracks de Gui Boratto, Tinlicker (Franbeats Vocal Edit), Guy J, Santiago García, Franbeats (Nous Voyageons) y más.'
  },
  {
    id: 'Rxtrjpy8JVI',
    start: 1300,
    titulo: 'Franbeats - Live set hibrido',
    anio: 2026,
    fecha: '2026-08-13',
    meta: 'Francisco Efebes (Franbeats) · Live Set Híbrido',
    descripcion:
      'Set híbrido de Franbeats combinando sintetizador Roland SE-02, controlador Akai Fire desbloqueado para Traktor y Pioneer CDJ 2000.'
  },
  {
    id: 'hXPEPzhPMFg',
    start: 380,
    titulo: 'Franbeats - Trip room vol.1 (set 1 hora)',
    anio: 2025,
    fecha: '2025-05-20',
    meta: 'Francisco Efebes (Franbeats) · Trip Room Set',
    descripcion:
      'Set de 1 hora para Trip Room con selecciones de Evigt Mörker, Roger Gerressen, Fort Romeau, Andrés Moris, Francisco Efebes aka Franbeats (Quasar), Guy J, Marc DePulse y Tinlicker (Franbeats vocal edit Mix).'
  },
  {
    id: '2Cx8mFtAY4Y',
    start: 129,
    titulo: 'Francisco Efebes (Franbeats) - Quasar',
    anio: 2021,
    fecha: '2021-10-30',
    meta: 'Purple Sun Records · Visual & Sound Design',
    descripcion:
      'Visual y audio de Quasar firmado por Francisco Efebes (Franbeats) para Purple Sun Records (Crossworlder music Ltd), con dirección visual de Francisco Efebes y producción asistente de Paula Vargas.'
  },
  {
    id: 'nPnId_SPyME',
    start: 129,
    titulo: 'Francisco Efebes (Franbeats) - Particulas',
    anio: 2022,
    fecha: '2022-06-13',
    meta: '925 music · Particulas & Sunset on Ibiza',
    descripcion:
      'Video oficial para Particulas y Sunset on Ibiza de Francisco Efebes (Franbeats) en 925 music, dirigido por Francisco Efebes con drone de Boris Bozo y Francisco Efebes y producción asistente de Paula Vargas.'
  },
  {
    id: 'XqMV8u_TPuU',
    start: 8,
    titulo: 'Franbeats - VoGage',
    anio: 2014,
    fecha: '2014-02-16',
    meta: 'Mistique Music · VA Mistique collection vol.19',
    descripcion:
      'Video de VoGage de Franbeats para Mistique Music (VA Mistique collection vol.19).'
  },
  {
    id: '2rkicOTD4G4',
    start: 8,
    titulo: 'Franbeats teaser',
    anio: 2012,
    fecha: '2012-03-22',
    meta: 'Franbeats · Teaser & Tracklist',
    descripcion:
      'Teaser de Franbeats con tracklist que incluye La playa (old version), Enjoy the moment, Day at the beach (original mix) ft. Lucas Hache y Old summer (original mix).'
  }
];

function crearTarjetaVideo(video) {
  const startParam = video.start ? `&start=${Number(video.start)}` : '';
  const embedSrc = `https://www.youtube-nocookie.com/embed/${video.id}?rel=0${startParam}`;

  return `
    <article class="video-card">
      <div class="video-frame-wrap">
        <iframe
          src="${embedSrc}"
          title="${video.titulo}"
          loading="lazy"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowfullscreen
        ></iframe>
      </div>
      <div class="video-body">
        <span class="video-meta">${video.meta} · ${video.fecha}</span>
        <h3 class="video-title">${video.titulo}</h3>
        <p class="video-desc">${video.descripcion}</p>
      </div>
    </article>
  `;
}

function renderVideos() {
  const container = document.getElementById('videos-list');
  if (!container) return;
  container.innerHTML = videosFranbeats.map(crearTarjetaVideo).join('');
}

// --- 8. CATÁLOGO PÚBLICO + PLAYLISTS EN LOCALSTORAGE ---
async function loadCatalog() {
  try {
    const res = await fetch('/api/canciones');
    catalogTracks = await res.json();
    renderCatalog();
    renderPlaylists();
  } catch (err) {
    console.error('Error cargando catálogo:', err);
  }
}

function renderCatalog() {
  const list = document.getElementById('catalog-list');
  if (!list) return;
  list.innerHTML = '';

  catalogTracks.forEach((track) => {
    const li = document.createElement('li');
    const label = `${track.artista ? `${track.artista} - ` : ''}${track.titulo}`;
    const audioSrc = track.url_audio || track.audio_url;

    li.innerHTML = `
      <span><strong>${label}</strong> (${track.bpm || 128} BPM)</span>
      <button data-deck="A">Deck A</button>
      <button data-deck="B">Deck B</button>
      <button data-add-pl>+ Playlist</button>
    `;

    li.querySelector('[data-deck="A"]').addEventListener('click', () => {
      cargarPistaEnDeck('A', audioSrc, label, track.bpm || 128);
    });
    li.querySelector('[data-deck="B"]').addEventListener('click', () => {
      cargarPistaEnDeck('B', audioSrc, label, track.bpm || 128);
    });
    li.querySelector('[data-add-pl]').addEventListener('click', () => {
      const playlists = getPlaylists();
      if (!playlists.length) {
        mostrarNotificacionFlotante('Crea primero una playlist en el panel de playlists.');
        return;
      }
      addTrackToPlaylist(playlists[0].id, track.id);
      renderPlaylists();
    });

    list.appendChild(li);
  });
}

function renderPlaylists() {
  const container = document.getElementById('playlists-container');
  if (!container) return;
  const playlists = getPlaylists();
  container.innerHTML = '';

  playlists.forEach((pl) => {
    const card = document.createElement('div');
    card.className = 'playlist-card';
    card.innerHTML = `<h4>${pl.nombre} <button data-del-pl>Eliminar</button></h4><ul></ul>`;

    card.querySelector('[data-del-pl]').addEventListener('click', () => {
      deletePlaylist(pl.id);
      renderPlaylists();
    });

    const ul = card.querySelector('ul');
    pl.trackIds.forEach((trackId) => {
      const track = catalogTracks.find((t) => t.id === trackId);
      if (!track) return;
      const label = `${track.artista ? `${track.artista} - ` : ''}${track.titulo}`;
      const audioSrc = track.url_audio || track.audio_url;
      const item = document.createElement('li');

      item.innerHTML = `
        <span>${label}</span>
        <button data-a>A</button>
        <button data-b>B</button>
        <button data-rm>x</button>
      `;
      item.querySelector('[data-a]').addEventListener('click', () => {
        cargarPistaEnDeck('A', audioSrc, label, track.bpm || 128);
      });
      item.querySelector('[data-b]').addEventListener('click', () => {
        cargarPistaEnDeck('B', audioSrc, label, track.bpm || 128);
      });
      item.querySelector('[data-rm]').addEventListener('click', () => {
        removeTrackFromPlaylist(pl.id, track.id);
        renderPlaylists();
      });
      ul.appendChild(item);
    });

    container.appendChild(card);
  });
}

// --- 9. PANEL ADMIN (GÉNEROS Y SUBIDA A CLOUDINARY + BD) ---
async function loadGenres() {
  const select = document.getElementById('track-genero');
  if (!select) return;

  try {
    const res = await fetch('/api/canciones/generos');
    if (!res.ok) return;
    const generos = await res.json();
    generos.forEach((g) => {
      const opt = document.createElement('option');
      opt.value = g.id;
      opt.textContent = g.nombre;
      select.appendChild(opt);
    });
  } catch (err) {
    console.error('Error cargando géneros:', err);
  }
}

function bindAdminUploadForm() {
  const form = document.getElementById('form-upload-track');
  const submitBtn = document.getElementById('btn-upload-track');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const adminKey = document.getElementById('admin-key')?.value.trim();
    const titulo = document.getElementById('track-titulo')?.value.trim();
    const artista = document.getElementById('track-artista')?.value.trim();
    const bpm = document.getElementById('track-bpm')?.value;
    const generoId = document.getElementById('track-genero')?.value;
    const audioFile = document.getElementById('track-audio')?.files?.[0];

    if (!adminKey || !titulo || !artista || !audioFile) {
      mostrarNotificacionFlotante('Completa la clave admin, datos de la pista y el archivo de audio.');
      return;
    }

    const formData = new FormData();
    formData.append('titulo', titulo);
    formData.append('artista', artista);
    formData.append('bpm', bpm || '128');
    if (generoId) formData.append('genero_id', generoId);
    formData.append('audio', audioFile);

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Subiendo a Cloudinary...';
    }

    try {
      const res = await fetch('/api/canciones', {
        method: 'POST',
        headers: {
          'x-admin-key': adminKey
        },
        body: formData
      });

      const data = await res.json();
      if (!res.ok) {
        mostrarNotificacionFlotante(data.error || 'No se pudo subir la pista.');
        return;
      }

      mostrarNotificacionFlotante(`"${data.titulo}" subida con éxito al catálogo.`);
      document.getElementById('track-titulo').value = '';
      document.getElementById('track-audio').value = '';
      await loadCatalog();
    } catch (err) {
      console.error('Error al subir canción:', err);
      mostrarNotificacionFlotante('Error de conexión al subir la pista.');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Subir a Cloudinary & Catálogo';
      }
    }
  });
}

// --- 9B. FORMULARIO DE CONTACTO (PESTAÑA INFO) ---
function bindContactForm() {
  const form = document.getElementById('form-contacto');
  const statusEl = document.getElementById('contacto-estado');
  const submitBtn = document.getElementById('btn-enviar-contacto');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const payload = {
      nombre: document.getElementById('contacto-nombre')?.value.trim() || '',
      email: document.getElementById('contacto-email')?.value.trim() || '',
      asunto: document.getElementById('contacto-asunto')?.value.trim() || '',
      mensaje: document.getElementById('contacto-mensaje')?.value.trim() || ''
    };

    if (!payload.nombre || !payload.email || !payload.asunto || !payload.mensaje) {
      mostrarNotificacionFlotante('Completa todos los campos del formulario de contacto.');
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Enviando...';
    }
    if (statusEl) statusEl.textContent = '';

    try {
      const res = await fetch('/api/contacto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'No se pudo enviar tu mensaje.';
        mostrarNotificacionFlotante(msg);
        if (statusEl) statusEl.textContent = msg;
        return;
      }

      form.reset();
      mostrarNotificacionFlotante('¡Mensaje enviado! Gracias por escribir a Franbeats.');
      if (statusEl) statusEl.textContent = 'Mensaje guardado correctamente.';
    } catch (err) {
      console.error('Error al enviar contacto:', err);
      mostrarNotificacionFlotante('Error de conexión al enviar el mensaje.');
      if (statusEl) statusEl.textContent = 'No se pudo conectar con el servidor.';
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Enviar mensaje';
      }
    }
  });
}

// --- 10. INICIALIZACIÓN DE EVENTOS DEL DOM ---
document.addEventListener('DOMContentLoaded', () => {
  setupRotaryKnobs();

  document.getElementById('play-a')?.addEventListener('click', () => togglePlay('A'));
  document.getElementById('play-b')?.addEventListener('click', () => togglePlay('B'));
  document.getElementById('cue-a')?.addEventListener('click', () => resetCue('A'));
  document.getElementById('cue-b')?.addEventListener('click', () => resetCue('B'));

  setupJogWheelInteraction('A');
  setupJogWheelInteraction('B');
  bindDeckFxControls('A');
  bindDeckFxControls('B');
  bindSyncControls();

  document.getElementById('vol-a')?.addEventListener('input', (e) => {
    if (decks.A.gainNode && audioCtx) {
      decks.A.gainNode.gain.setValueAtTime(e.target.value, audioCtx.currentTime);
    }
  });
  document.getElementById('vol-b')?.addEventListener('input', (e) => {
    if (decks.B.gainNode && audioCtx) {
      decks.B.gainNode.gain.setValueAtTime(e.target.value, audioCtx.currentTime);
    }
  });

  document.getElementById('master-vol')?.addEventListener('input', (e) => {
    initAudio();
    if (masterGain && audioCtx) {
      masterGain.gain.setValueAtTime(Number(e.target.value), audioCtx.currentTime);
    }
  });

  document.getElementById('crossfader')?.addEventListener('input', (e) => {
    initAudio();
    updateCrossfader(e.target.value);
  });

  document.getElementById('pitch-a')?.addEventListener('input', (e) => cambiarPitch('A', e.target.value));
  document.getElementById('pitch-b')?.addEventListener('input', (e) => cambiarPitch('B', e.target.value));

  ['A', 'B'].forEach((id) => {
    const lower = id.toLowerCase();
    document.getElementById(`hi-${lower}`)?.addEventListener('input', (e) => {
      if (decks[id].filters.high && audioCtx) {
        decks[id].filters.high.gain.setValueAtTime(e.target.value, audioCtx.currentTime);
      }
    });
    document.getElementById(`mid-${lower}`)?.addEventListener('input', (e) => {
      if (decks[id].filters.mid && audioCtx) {
        decks[id].filters.mid.gain.setValueAtTime(e.target.value, audioCtx.currentTime);
      }
    });
    document.getElementById(`low-${lower}`)?.addEventListener('input', (e) => {
      if (decks[id].filters.low && audioCtx) {
        decks[id].filters.low.gain.setValueAtTime(e.target.value, audioCtx.currentTime);
      }
    });
  });

  document.getElementById('btn-create-playlist')?.addEventListener('click', () => {
    const input = document.getElementById('new-playlist-name');
    if (input && createPlaylist(input.value)) {
      input.value = '';
      renderPlaylists();
    }
  });

  initProgramasShowcase();
  renderDiscografia();
  renderVideos();
  loadGenres();
  loadCatalog();
  bindAdminUploadForm();
  bindContactForm();
});
