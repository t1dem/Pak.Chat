import { contextBridge, ipcRenderer, type IpcRendererEvent, webUtils } from 'electron'
import type { Bridge } from '@shared/bridge'
import type { AppEvent } from '@shared/types'

const bridge: Bridge = {
  call: (name, args) => ipcRenderer.invoke('call', name, args),
  async keepFile(file) {
    // Files from a browser or the clipboard have no path.
    const source = webUtils.getPathForFile(file) || new Uint8Array(await file.arrayBuffer())
    return ipcRenderer.invoke('keepFile', file.name, source)
  },
  onEvent(listener) {
    const receive = (_: IpcRendererEvent, event: AppEvent) => listener(event)
    ipcRenderer.on('event', receive)
    return () => ipcRenderer.off('event', receive)
  },
}

contextBridge.exposeInMainWorld('bridge', bridge)
