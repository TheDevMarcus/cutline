// Proves the published GitHub release is discoverable by the real updater.
//
// electron-updater picks its channel file from process.platform, so on Linux it
// would ask for latest-linux.yml. We pretend to be win32 *before* loading the
// library, then drive NsisUpdater — the exact class and code path the shipped
// Windows build uses — against the live release.

module.exports = async function check() {
  const pkg = require('../package.json');
  const expect = pkg.version;
  const realPlatform = process.platform;
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });

  let bad = 0;
  try {
    const { NsisUpdater } = require('electron-updater');

    const up = new NsisUpdater({ provider: 'github', owner: 'TheDevMarcus', repo: 'cutline' });
    up.forceDevUpdateConfig = true;   // unpackaged builds skip updating otherwise
    up.autoDownload = false;
    up.currentVersion = '0.0.1';      // pretend we're behind
    up.logger = null;

    const res = await up.checkForUpdates();
    const i = res && res.updateInfo;
    if (!i) { console.log('  FAIL  no update info returned'); return 1; }

    const file = (i.files && i.files[0]) || {};
    console.log('  version offered :', i.version);
    console.log('  artifact        :', file.url);
    console.log('  bytes           :', file.size);
    console.log('  sha512          :', (file.sha512 || '').slice(0, 28) + '...');

    const checks = [
      [`offers version ${expect}`,  i.version === expect],
      ['artifact name matches',     file.url === `Cutline-Setup-${expect}.exe`],
      ['size looks sane',           file.size > 50 * 1024 * 1024],
      ['sha512 present',            !!file.sha512]
    ];
    for (const [n, ok] of checks) { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${n}`); if (!ok) bad++; }
    return bad === 0 ? 0 : 1;
  } catch (err) {
    console.log('  FAIL  updater threw:', (err && err.message) || err);
    return 1;
  } finally {
    Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true });
  }
};
