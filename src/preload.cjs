'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('saruBridge', {
  onData(callback) {
    ipcRenderer.on('window-data', (_event, data) => callback(data));
  },
  consent(allow) {
    ipcRenderer.send('consent-respond', Boolean(allow));
  },
  pinSubmit(pin) {
    ipcRenderer.send('pin-submit', String(pin));
  },
  pinCancel() {
    ipcRenderer.send('pin-cancel');
  },
  getSettings() {
    return ipcRenderer.invoke('settings:get');
  },
  saveSettings(value) {
    return ipcRenderer.invoke('settings:save', value);
  },
  detectModule(cardTypeId) {
    return ipcRenderer.invoke('settings:detect', String(cardTypeId || ''));
  },
  openStartupSettings() {
    return ipcRenderer.invoke('settings:open-startup');
  },
  openExternal(url) {
    return ipcRenderer.invoke('shell:open-external', String(url || ''));
  },
  close() {
    ipcRenderer.send('window:close');
  },
});
