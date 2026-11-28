'use strict';

const RELEASE_FEED = 'https://raw.githubusercontent.com/theashutoshn/Folbum/release-feed/latest.json';
const RELEASE_PAGE = 'https://github.com/theashutoshn/Folbum/releases/tag/';
const DAY_MS = 24 * 60 * 60 * 1000;

function readUpdateSetting(key) {
  try { return JSON.parse(localStorage.getItem('folbum.update.' + key)); }
  catch { return null; }
}

function saveUpdateSetting(key, value) {
  try { localStorage.setItem('folbum.update.' + key, JSON.stringify(value)); }
  catch { /* The banner still works when browser storage is unavailable. */ }
}

// Only stable releases enter the feed. At the same core version, a stable
// release supersedes an installed prerelease (e.g. v1.0.0-rc.1).
function parseRelease(version) {
  if (typeof version !== 'string') return null;
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[\w.-]+)?(?:\+[\w.-]+)?$/.exec(version);
  return match && {parts: match.slice(1, 4).map(BigInt), prerelease: Boolean(match[4])};
}

function isNewerRelease(latest, installed) {
  for (let i = 0; i < latest.parts.length; i++) {
    if (latest.parts[i] !== installed.parts[i]) return latest.parts[i] > installed.parts[i];
  }
  return installed.prerelease;
}

async function checkForRelease() {
  const {version} = await api('version');
  $('installedVersion').textContent = 'Folbum ' + version;
  const installed = parseRelease(version);
  if (!installed) return;

  const cached = readUpdateSetting('feed');
  let feed = cached?.feed;
  const age = Date.now() - cached?.checkedAt;
  if (!(age >= 0 && age < DAY_MS)) {
    try {
      const response = await fetch(RELEASE_FEED, {
        credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache'
      });
      if (response.ok) {
        const candidate = await response.json();
        if (validReleaseFeed(candidate)) {
          feed = candidate;
          saveUpdateSetting('feed', {checkedAt: Date.now(), feed});
        }
      }
    } catch { /* An offline browser can still display a previously seen release. */ }
  }

  if (!validReleaseFeed(feed) || !isNewerRelease(parseRelease(feed.version), installed)
      || readUpdateSetting('dismissed') === feed.version) return;

  $('releaseMessage').textContent = `Folbum ${feed.version} is available. You're running ${version}.`;
  $('releaseNotes').href = feed.release_url;
  $('releaseBanner').hidden = false;
  $('dismissRelease').onclick = () => {
    $('releaseBanner').hidden = true;
    saveUpdateSetting('dismissed', feed.version);
  };
}

function validReleaseFeed(feed) {
  return typeof feed?.version === 'string' && /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(feed.version)
    && feed.release_url === RELEASE_PAGE + feed.version;
}

checkForRelease().catch(() => { /* Version lookup is optional for the dashboard. */ });
