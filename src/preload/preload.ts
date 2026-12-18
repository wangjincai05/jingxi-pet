import { contextBridge, ipcRenderer } from 'electron';
import type {
  CareActionResult,
  CareAction,
  CareStatePayload,
  JingxiApi,
  PetHitMask,
  PlayPayload,
  RemindersView,
  SettingsView,
} from '../shared/api';

const api: JingxiApi = {
  settings: {
    get: () => ipcRenderer.invoke('settings:get') as Promise<SettingsView>,
    update: (patch) => ipcRenderer.invoke('settings:update', patch) as Promise<SettingsView>,
    onState: (callback) => {
      const listener = (_event: unknown, payload: SettingsView) => callback(payload);
      ipcRenderer.on('settings:state', listener);
      return () => ipcRenderer.removeListener('settings:state', listener);
    },
  },
  care: {
    get: () => ipcRenderer.invoke('care:get') as Promise<CareStatePayload>,
    action: (action: CareAction) => ipcRenderer.invoke('care:action', action) as Promise<CareActionResult>,
    onState: (callback) => {
      const listener = (_event: unknown, payload: CareStatePayload) => callback(payload);
      ipcRenderer.on('care:state', listener);
      return () => ipcRenderer.removeListener('care:state', listener);
    },
  },
  reminders: {
    get: () => ipcRenderer.invoke('reminders:get') as Promise<RemindersView>,
    toggle: (id: string) => ipcRenderer.invoke('reminders:toggle', id) as Promise<RemindersView>,
    add: (text: string, minutes: number) => ipcRenderer.invoke('reminders:add', { text, minutes }) as Promise<RemindersView>,
    remove: (id: string) => ipcRenderer.invoke('reminders:remove', id) as Promise<RemindersView>,
    onState: (callback) => {
      const listener = (_event: unknown, payload: RemindersView) => callback(payload);
      ipcRenderer.on('reminders:state', listener);
      return () => ipcRenderer.removeListener('reminders:state', listener);
    },
  },
  pet: {
    dragStart: (x: number, y: number) => ipcRenderer.send('pet:drag-start', { x, y }),
    dragMove: (x: number, y: number) => ipcRenderer.send('pet:drag-move', { x, y }),
    dragEnd: () => ipcRenderer.send('pet:drag-end'),
    mask: (mask: PetHitMask) => ipcRenderer.send('pet:mask', mask),
    contextMenu: () => ipcRenderer.send('pet:context-menu'),
    onPlay: (callback) => {
      const listener = (_event: unknown, payload: PlayPayload) => callback(payload);
      ipcRenderer.on('pet:play', listener);
      return () => ipcRenderer.removeListener('pet:play', listener);
    },
    onBubble: (callback) => {
      const listener = (_event: unknown, text: string) => callback(text);
      ipcRenderer.on('pet:bubble', listener);
      return () => ipcRenderer.removeListener('pet:bubble', listener);
    },
  },
  dashboard: {
    close: () => ipcRenderer.send('dashboard:close'),
    open: () => ipcRenderer.send('dashboard:open'),
    onTab: (callback) => {
      const listener = (_event: unknown, tab: string) => callback(tab);
      ipcRenderer.on('dashboard:tab', listener);
      return () => ipcRenderer.removeListener('dashboard:tab', listener);
    },
  },
  quit: () => ipcRenderer.send('app:quit'),
};

contextBridge.exposeInMainWorld('jingxi', api);
