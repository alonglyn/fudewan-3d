import { initSchemeB } from './schemeB.js';

const controllers = {
  'scheme-b': null,
  'scheme-a': null,
};
const pendingInit = new Map();

let activeMode = 'scheme-b';

async function ensureInit(mode) {
  if (controllers[mode]) return controllers[mode];
  if (pendingInit.has(mode)) return pendingInit.get(mode);

  const task = (async () => {
    if (mode === 'scheme-b') {
      controllers[mode] = initSchemeB(document.getElementById('scheme-b-canvas'));
    } else if (mode === 'scheme-a') {
      const { initSchemeA } = await import('./schemeA.js');
      controllers[mode] = initSchemeA(document.getElementById('scheme-a-canvas'));
    }
    return controllers[mode];
  })();

  pendingInit.set(mode, task);
  try {
    return await task;
  } finally {
    pendingInit.delete(mode);
  }
}

function syncTopbarQuickActions(mode) {
  const gotoRouyanBtn = document.getElementById('btn-goto-rouyan');
  if (gotoRouyanBtn) {
    gotoRouyanBtn.classList.toggle('hidden', mode !== 'scheme-b');
  }
}

async function switchMode(nextMode) {
  if (nextMode === activeMode && controllers[activeMode]) return;

  const prev = controllers[activeMode];
  if (prev && typeof prev.setActive === 'function') {
    prev.setActive(false);
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === nextMode);
  });
  document.querySelectorAll('.mode-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `panel-${nextMode}`);
  });

  activeMode = nextMode;
  syncTopbarQuickActions(nextMode);
  const ctrl = await ensureInit(nextMode);
  if (activeMode === nextMode && ctrl && typeof ctrl.setActive === 'function') {
    ctrl.setActive(true);
  }
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    void switchMode(btn.dataset.mode);
  });
});

// HUD Photo Mode toggle
const hudBtn = document.getElementById('btn-toggle-hud');
function toggleHud() {
  document.body.classList.toggle('hud-hidden');
}
hudBtn?.addEventListener('click', toggleHud);

window.addEventListener('keydown', (e) => {
  if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
  if (e.code === 'KeyH') {
    toggleHud();
  }
});

// Register Service Worker in production builds for instant repeat loads
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  });
}

// Boot Scheme B first (immediate real-terrain + walkable shop experience)
syncTopbarQuickActions('scheme-b');
void ensureInit('scheme-b').then((boot) => {
  if (activeMode === 'scheme-b' && boot && typeof boot.setActive === 'function') {
    boot.setActive(true);
  }
});
