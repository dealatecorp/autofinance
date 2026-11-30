const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktopApp', {
  print: () => ipcRenderer.send('desktop:print'),
  saveRecoveryBackup: data => ipcRenderer.invoke('desktop:recovery-backup', data)
});
