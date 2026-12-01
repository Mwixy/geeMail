'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const call = async (ch, ...args) => {
  const r = await ipcRenderer.invoke(ch, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};

contextBridge.exposeInMainWorld('api', {
  accounts: () => call('accounts:list'),
  guess: (email) => call('accounts:guess', email),
  addAccount: (input) => call('accounts:add', input),
  removeAccount: (id) => call('accounts:remove', id),
  selectAccount: (id) => call('accounts:select', id),
  folders: (id) => call('mail:folders', id),
  list: (id, path, opts) => call('mail:list', id, path, opts),
  cached: (id, path) => call('mail:cached', id, path),
  snippets: (id, path, uids) => call('mail:snippets', id, path, uids),
  get: (id, path, uid) => call('mail:get', id, path, uid),
  flag: (id, path, uids, flag, on) => call('mail:flag', id, path, uids, flag, on),
  move: (id, path, uids, target) => call('mail:move', id, path, uids, target),
  remove: (id, path, uids) => call('mail:delete', id, path, uids),
  markAllRead: (id, path) => call('mail:markAllRead', id, path),
  send: (id, msg) => call('mail:send', id, msg),
  saveDraft: (id, msg) => call('mail:draft', id, msg),
  original: (id, path, uid) => call('mail:original', id, path, uid),
  saveAttachment: (id, path, uid, index) => call('mail:saveAttachment', id, path, uid, index),
  pickFiles: () => call('dialog:pickFiles'),
  openExternal: (url) => call('app:openExternal', url),
  print: () => call('app:print'),
  setTheme: (t) => call('app:theme', t),
  on: (ch, fn) => {
    if (!['mail:exists', 'compose:mailto'].includes(ch)) return;
    ipcRenderer.on(ch, (_e, d) => fn(d));
  },
});
