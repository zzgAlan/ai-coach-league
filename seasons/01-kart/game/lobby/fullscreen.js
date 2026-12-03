const page = document.documentElement;
const lobbyButton = document.querySelector('[data-fullscreen-toggle]');
const raceButton = lobbyButton.cloneNode(true);
document.querySelector('#arena .bar-right').prepend(raceButton);

const nativeWindow = matchMedia('(display-mode: fullscreen)');
const supported = document.fullscreenEnabled || document.webkitFullscreenEnabled;
const getElement = () => document.fullscreenElement || document.webkitFullscreenElement;
let autoOnStart = !nativeWindow.matches;
let noticeTimer;

function updateButtons() {
  const active = Boolean(getElement());
  if (active || nativeWindow.matches) autoOnStart = false;
  for (const button of [lobbyButton, raceButton]) {
    // Native window full screen is controlled by the browser's own menu or keyboard shortcut.
    button.hidden = !supported || (nativeWindow.matches && !active);
    button.textContent = active ? '退出全屏' : '全屏';
    button.setAttribute('aria-pressed', String(active));
  }
}

async function toggleFullscreen(showFailure) {
  autoOnStart = false;
  try {
    if (getElement()) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else document.webkitExitFullscreen();
    } else if (page.requestFullscreen) {
      await page.requestFullscreen();
    } else {
      page.webkitRequestFullscreen();
    }
  } catch {
    if (showFailure) {
      const notice = document.getElementById('toast');
      notice.textContent = '请从浏览器的显示菜单进入全屏。';
      notice.hidden = false;
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => { notice.hidden = true; }, 3600);
    }
  }
}

for (const button of [lobbyButton, raceButton]) {
  button.addEventListener('click', () => toggleFullscreen(true));
}
for (const id of ['challenge', 'spectate']) {
  document.getElementById(id).addEventListener('click', () => {
    if (autoOnStart && supported && !getElement() && !nativeWindow.matches) toggleFullscreen(false);
  }, {capture: true});
}
document.addEventListener('fullscreenchange', updateButtons);
document.addEventListener('webkitfullscreenchange', updateButtons);
nativeWindow.addEventListener('change', updateButtons);
updateButtons();
