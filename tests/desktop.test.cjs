const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { assetPath, APP_URL } = require('../desktop/paths.cjs');

test('desktop protocol serves only bundled application resources', () => {
  const root=path.resolve(__dirname,'..');
  assert.equal(assetPath(APP_URL,root),path.join(root,'index.html'));
  assert.equal(assetPath('profitplus://app/assets/phonepe-qr.png',root),path.join(root,'assets','phonepe-qr.png'));
  for(const url of [
    'https://app/index.html','profitplus://other/index.html','profitplus://app/desktop/main.cjs',
    'profitplus://app/package.json','profitplus://app/vendor/%2e%2e%2fdesktop/main.cjs',
    'profitplus://app/vendor/../../outside.txt','profitplus://app/vendor/%5c..%5cdesktop/main.cjs',
    'profitplus://app/.git/config','profitplus://app/%00','not a URL'
  ])assert.equal(assetPath(url,root),null,url);
});
