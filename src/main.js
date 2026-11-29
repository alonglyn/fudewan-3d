import { initSchemeB } from './schemeB.js';
import { initSchemeA } from './schemeA.js';

const controllers = {
  'scheme-b': null,
  'scheme-a': null,
};

let activeMode = 'scheme-b';

function ensureInit(mode) {
  if (controllers[mode]) return controllers[mode];
  if (mode === 'scheme-b') {
    controllers[mode] = initSchemeB(document.getElementById('scheme-b-canvas'));
  } else if (mode === 'scheme-a') {
    controllers[mode] = initSchemeA(document.getElementById('scheme-a-canvas'));
  }
  return controllers[mode];
}

function syncTopbarQuickActions(mode) {
  const gotoRouyanBtn = document.getElementById('btn-goto-rouyan');
  if (gotoRouyanBtn) {
    gotoRouyanBtn.classList.toggle('hidden', mode !== 'scheme-b');
  }
}

function switchMode(nextMode) {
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
  const ctrl = ensureInit(nextMode);
  if (ctrl && typeof ctrl.setActive === 'function') {
    ctrl.setActive(true);
  }
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchMode(btn.dataset.mode));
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

// Boot Scheme B first (immediate real-terrain + walkable shop experience)
syncTopbarQuickActions('scheme-b');
const boot = ensureInit('scheme-b');
if (boot && typeof boot.setActive === 'function') {
  boot.setActive(true);
}
