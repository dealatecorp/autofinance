const { app, BrowserWindow, Menu, protocol, net, ipcMain, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { assetPath, APP_URL } = require('./paths.cjs');

protocol.registerSchemesAsPrivileged([{ scheme: 'profitplus', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
// A stable profile keeps records when the application is updated or moved.
const profile = app.commandLine.getSwitchValue('user-data-dir') || path.join(app.getPath('appData'), 'PROFIT Plus Auto Finance');
app.setPath('userData', profile);
let mainWindow;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });
  app.whenReady().then(() => {
    protocol.handle('profitplus', async request => {
      const file = assetPath(request.url, path.resolve(__dirname, '..'));
      if (!file) return new Response('Not found', { status: 404 });
      try { return await net.fetch(pathToFileURL(file).toString()); }
      catch { return new Response('Not found', { status: 404 }); }
    });
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  }).catch(error => { dialog.showErrorBox('Unable to start PROFIT Plus', error.message); app.quit(); });
}
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

function trusted(event) {
  return mainWindow && event.sender === mainWindow.webContents && event.senderFrame?.url === APP_URL;
}
ipcMain.on('desktop:print', event => {
  if (!trusted(event)) return;
  mainWindow.webContents.print({ silent: false, printBackground: true }, (success, reason) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.executeJavaScript("window.dispatchEvent(new Event('afterprint'));");
    if (!success && reason && !/cancel/i.test(reason)) dialog.showErrorBox('Printing failed', reason);
  });
});
ipcMain.handle('desktop:recovery-backup', async (event, data) => {
  if (!trusted(event) || typeof data !== 'string' || Buffer.byteLength(data) > 50 * 1024 * 1024) throw new Error('Invalid backup request.');
  const backup = JSON.parse(data);
  if (backup.format !== 'profitplus-backup' || !Array.isArray(backup.store?.customers) || !Array.isArray(backup.store?.transactions)) throw new Error('Invalid backup.');
  const directory = path.join(app.getPath('userData'), 'backups');
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(path.join(directory, `before-restore-${Date.now()}.json`), data, { flag: 'wx' });
});

function createWindow() {
  mainWindow = new BrowserWindow({
    title: 'PROFIT Plus Auto Finance', width: 1440, height: 1000, minWidth: 900, minHeight: 650,
    show: false, backgroundColor: '#f3f5f9', icon: path.join(__dirname, 'resources', 'icon.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  mainWindow.once('ready-to-show', () => { if (!app.commandLine.hasSwitch('hidden')) { mainWindow.maximize(); mainWindow.show(); } });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => { if (url !== APP_URL) event.preventDefault(); });
  mainWindow.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  mainWindow.webContents.session.setPermissionCheckHandler(() => false);
  mainWindow.webContents.session.on('will-download', (_event, item) => {
    const extension = path.extname(item.getFilename()).slice(1);
    item.setSaveDialogOptions({ title: 'Save export', filters: [{ name: extension === 'pdf' ? 'PDF document' : 'Finance backup', extensions: [extension || '*'] }] });
  });
  const backupAction = action => mainWindow?.webContents.executeJavaScript(`document.querySelector('[data-action="${action}"]').click()`);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [
      { label: 'Export data backup…', click: () => backupAction('export-backup') },
      { label: 'Restore data backup…', click: () => backupAction('import-backup') },
      { type: 'separator' }, { role: 'quit' }
    ] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'togglefullscreen' }] },
    { label: 'Help', submenu: [{ label: 'About PROFIT Plus', click: () => dialog.showMessageBox(mainWindow, { title: 'PROFIT Plus Auto Finance', message: `PROFIT Plus Auto Finance ${app.getVersion()}`, detail: 'Offline finance workspace. Use File > Export data backup to keep a copy of your records.' }) }] }
  ]));
  mainWindow.loadURL(APP_URL);
}
