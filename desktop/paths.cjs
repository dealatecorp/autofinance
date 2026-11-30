const path = require('node:path');
const APP_URL = 'profitplus://app/index.html';
function assetPath(rawUrl, root) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'profitplus:' || url.host !== 'app') return null;
    const relative = decodeURIComponent(url.pathname).replace(/^\//, '');
    if (relative.split('/').some(part => part === '..' || part === '.')) return null;
    if (!['index.html', 'app.js', 'styles.css', 'overrides.css', 'logo.jpeg'].includes(relative) && !/^(assets|vendor)\/[a-zA-Z0-9_./-]+$/.test(relative)) return null;
    const resolved = path.resolve(root, relative);
    if (!resolved.startsWith(path.resolve(root) + path.sep)) return null;
    return resolved;
  } catch { return null; }
}
module.exports = { assetPath, APP_URL };
