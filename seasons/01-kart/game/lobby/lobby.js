import '../src/ui.js';

const byId = id => document.getElementById(id);
const icons = {
  book: '<path d="M3 4.5c4-1 7 0 9 2 2-2 5-3 9-2v14c-4-1-7 0-9 2-2-2-5-3-9-2zM12 6.5v14"/>',
  route: '<path d="M5 16 9 5a2 2 0 0 1 3-1l7 5a2 2 0 0 1 0 3l-5 2-2 5a2 2 0 0 1-3 1l-3-1a2 2 0 0 1-1-3z"/>',
  sliders: '<path d="M4 7h8m5 0h3M4 17h3m5 0h8"/><circle cx="14.5" cy="7" r="2.5"/><circle cx="9.5" cy="17" r="2.5"/>',
  wheel: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.2"/><path d="m4 9 6 2m4 0 6-2m-8 5v6"/>',
};
for (const icon of document.querySelectorAll('[data-icon]')) {
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">'+icons[icon.dataset.icon]+'</svg>';
}

const levelField = byId('sparringLevel');
for (const option of document.querySelectorAll('[name=opponent]')) {
  option.checked = option.value === levelField.value;
  option.addEventListener('change', () => {levelField.value = option.value;});
}
for (const opener of document.querySelectorAll('[data-open]')) {
  opener.addEventListener('click', () => byId(opener.dataset.open).showModal());
}
for (const button of document.querySelectorAll('.close-dialog')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}
byId('trackCards').addEventListener('click', event => {
  if (event.target.closest('.track-card')) byId('courses').close();
});
// The race reads these same selects at the starting grid, on either starting side.
const kitFields = byId('kitFields');
const inlineKit = kitFields.parentElement;
const kitDialog = byId('kitDialog');
const editKit = byId('editKit');
const compactKit = matchMedia([
  '(max-width:680px) and (max-height:810px)',
  '(max-width:360px) and (max-height:850px)',
  '(orientation:landscape) and (max-height:600px)',
  '(pointer:coarse) and (orientation:landscape) and (max-height:820px)',
].join(', '));
const kitSelects = ['humanGear', 'humanPart1', 'humanPart2', 'boostTier1', 'boostTier2', 'boostTier3'].map(byId);
const kitModes = [...document.querySelectorAll('input[name="kitMode"]')];
const readKit = () => kitSelects.map(select => select.value);
const defaultKit = readKit();
const kitKey = 'kart-lobby-player-kit-v1';
let customKit = defaultKit.slice();
let kitMode = 'default';

try {
  const saved = JSON.parse(localStorage.getItem(kitKey));
  if (Array.isArray(saved?.custom) && saved.custom.length === 3) saved.custom.push(...defaultKit.slice(3));
  if (Array.isArray(saved?.custom) && saved.custom.length === kitSelects.length &&
      kitSelects.every((select, i) => Array.from(select.options).some(option => option.value === saved.custom[i])) &&
      (!saved.custom[1] || saved.custom[1] !== saved.custom[2])) {
    customKit = saved.custom;
    if (saved.mode === 'custom') kitMode = 'custom';
  }
} catch { /* Storage may be unavailable in private browsing. */ }

function showKitSummary() {
  const labels = kitSelects.slice(0,3).map(select => select.selectedOptions[0]).filter(option => option?.value);
  const names = labels.map(option => option.text);
  if (names.length === 1) names.push('无配件');
  byId('setupSummary').textContent = names.join(' · ');
}

function savePlayerKit() {
  try { localStorage.setItem(kitKey, JSON.stringify({mode:kitMode, custom:customKit})); } catch {}
}

function placeKitEditor() {
  if (compactKit.matches) {
    if (kitFields.parentElement !== kitDialog) kitDialog.querySelector('.dialog-done').before(kitFields);
  } else {
    if (kitDialog.open) kitDialog.close();
    if (kitFields.parentElement !== inlineKit) inlineKit.append(kitFields);
  }
  editKit.hidden = !compactKit.matches || kitMode !== 'custom';
}

function useKit(mode) {
  kitMode = mode;
  kitModes.forEach(input => { input.checked = input.value === mode; });
  const values = mode === 'custom' ? customKit : defaultKit;
  kitSelects.forEach((select, i) => { select.value = values[i]; });
  // Refresh the shared budget, upgrade hints and duplicate-option exclusions.
  byId('humanPart1').dispatchEvent(new Event('change'));
  kitFields.hidden = mode !== 'custom';
  placeKitEditor();
  showKitSummary();
}

for (const input of kitModes) {
  input.addEventListener('change', () => {
    useKit(input.value);
    savePlayerKit();
    if (kitMode === 'custom' && compactKit.matches) kitDialog.showModal();
  });
}
editKit.addEventListener('click', () => kitDialog.showModal());
compactKit.addEventListener('change', placeKitEditor);
kitFields.addEventListener('change', () => {
  customKit = readKit();
  showKitSummary();
  savePlayerKit();
});
useKit(kitMode);
