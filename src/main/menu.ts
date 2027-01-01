import { Menu, type MenuItemConstructorOptions } from 'electron'
import { type Command, commandKeys } from '@shared/types'

export function setMenu(run: (command: Command) => void) {
  const item = (label: string, command: Command, accelerator = commandKeys[command]): MenuItemConstructorOptions => ({
    label, accelerator, click: () => run(command),
  })
  const separator: MenuItemConstructorOptions = { type: 'separator' }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      role: 'appMenu',
      submenu: [
        { role: 'about' }, separator, item('Settings…', 'settings'), separator,
        { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, separator, { role: 'quit' },
      ],
    },
    { label: 'File', submenu: [item('New Chat', 'newChat'), item('Search Chats…', 'search'), separator, { role: 'close' }] },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        item('Toggle Sidebar', 'toggleSidebar'), separator,
        item('Previous Chat', 'previousChat'), item('Next Chat', 'nextChat'), separator,
        item('Zoom In', 'zoomIn'),
        // Plus sits on the same key as equals, and either should work.
        { ...item('Zoom In', 'zoomIn', 'CmdOrCtrl+Plus'), visible: false, acceleratorWorksWhenHidden: true },
        item('Zoom Out', 'zoomOut'), item('Actual Size', 'zoomReset'), separator,
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ]))
}
