// The only bridge between the window and the computer
const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('native', {
  call: (name, arg) => ipcRenderer.invoke('api', name, arg), pathOf: f => webUtils.getPathForFile(f),
  onJob: f => ipcRenderer.on('job', (e, m) => f(m)), onProg: f => ipcRenderer.on('prog', (e, m) => f(m)), onPart: f => ipcRenderer.on('part', (e, m) => f(m)), onNeed: f => ipcRenderer.on('need', (e, m) => f(m)), onTab: f => ipcRenderer.on('tab', (e, m) => f(m))
});
