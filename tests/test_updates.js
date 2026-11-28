const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');

const script = fs.readFileSync(require.resolve('../static/updates.js'), 'utf8');
const releasePage = 'https://github.com/theashutoshn/Folbum/releases/tag/';

async function openDashboard(installed, latest, storage = new Map()) {
  const nodes = {installedVersion: {}, releaseBanner: {hidden: true}, releaseMessage: {}, releaseNotes: {}, dismissRelease: {}};
  let requests = 0;
  await vm.runInNewContext(script, {
    $: id => nodes[id],
    api: async path => { assert.equal(path, 'version'); return {version: installed}; },
    localStorage: {getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value)},
    fetch: async () => {
      requests++;
      if (!latest) throw new Error('Offline');
      return {ok: true, json: async () => ({version: latest, release_url: releasePage + latest})};
    }
  });
  assert.equal(nodes.installedVersion.textContent, 'Folbum ' + installed);
  return {nodes, requests};
}

test('uses numeric release order, skips custom builds, handles offline and prerelease versions', async () => {
  for (const [installed, latest, visible, requests] of [
    ['v0.9.0', 'v0.10.0', true, 1],
    ['v0.10.0', 'v0.9.0', false, 1],
    ['v0.10.0', 'v0.10.0', false, 1],
    ['v1.0.0-rc.1', 'v1.0.0', true, 1],
    ['nas-test-1', 'v1.0.0', false, 0],
    ['v1.0.0', null, false, 1],
    ['v1.0.0', 'broken', false, 1]
  ]) {
    const result = await openDashboard(installed, latest);
    assert.equal(result.requests, requests);
    assert.equal(result.nodes.releaseBanner.hidden, !visible);
    if (visible) assert.equal(result.nodes.releaseNotes.href, releasePage + latest);
  }
});

test('reuses the feed across loads and remembers dismissal for just one release', async () => {
  const storage = new Map();
  const first = await openDashboard('v1.0.0', 'v1.1.0', storage);
  first.nodes.dismissRelease.onclick();
  assert.equal(first.nodes.releaseBanner.hidden, true);
  const next = await openDashboard('v1.0.0', null, storage);
  assert.equal(next.requests, 0);
  assert.equal(next.nodes.releaseBanner.hidden, true);
  const cached = JSON.parse(storage.get('folbum.update.feed'));
  storage.set('folbum.update.feed', JSON.stringify({...cached, checkedAt: 0}));
  const newer = await openDashboard('v1.0.0', 'v1.2.0', storage);
  assert.equal(newer.nodes.releaseBanner.hidden, false);
});
