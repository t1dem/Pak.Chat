import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { nativeImage, shell, systemPreferences } from 'electron'
import type { Platform } from './index'

const home = homedir()

/** Models know this way, but lose time on its details: a mistake in them draws nothing and reports nothing. */
const drawPdf = `osascript -l JavaScript -e 'ObjC.import("PDFKit"); ObjC.import("AppKit"); function run([path, password, folder, first, last]) { const pdf = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(path)); pdf.unlockWithPassword(password); for (let page = +first; page <= Math.min(last, pdf.pageCount); page++) $.NSBitmapImageRep.imageRepWithData(pdf.pageAtIndex(page - 1).thumbnailOfSizeForBox($.NSMakeSize(1400, 1400), 0).TIFFRepresentation).representationUsingTypeProperties(4, $({})).writeToFileAtomically(folder + "/page-" + page + ".png", false); return pdf.pageCount + " pages" + String.fromCharCode(10) + ObjC.unwrap(pdf.string) }' file.pdf "password" folder 1 3`
/** On a Mac without them, python3 and the others only open a window that offers to install them. */
const developerTools = 'python3, swift, git and clang may be missing, and then they bother the user with an installer window, so run them only after `xcode-select -p` has succeeded.'

export const darwin: Platform = {
  toolFolders: [
    join(home, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', join(home, '.claude/local'),
    join(home, '.bun/bin'), join(home, '.npm-global/bin'),
  ],
  toolFile: (name) => name,
  codexTarget: `${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-apple-darwin`,
  privateFolders: ['/Volumes', '/private/tmp', '/private/var/folders'],
  builtIn: `bsdtar unpacks zip, 7z, rar, iso and tar. textutil turns old Word documents into text. sips converts pictures. perl runs scripts. osascript opens a PDF with its password, prints its text and draws pages: \`${drawPdf}\`. ${developerTools}`,
  window: {
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 18 },
    vibrancy: 'sidebar',
    visualEffectState: 'followWindow',
  },
  staysOpen: true,
  async standInBrowser(folder) {
    const program = join(folder, 'browser')
    await writeFile(
      program,
      `#!/bin/sh\ncd "$(dirname "$0")" && printf '%s' "$1" > partial && mv partial address\n`,
      { mode: 0o700 },
    )
    return { program, address: join(folder, 'address') }
  },
  async convertImage(data, extension) {
    if (!/^\w+$/.test(extension)) return
    const folder = await mkdtemp(join(tmpdir(), 'pak-chat-'))
    try {
      const path = join(folder, `image.${extension}`)
      await writeFile(path, data)
      const image = await nativeImage.createThumbnailFromPath(path, { width: 2048, height: 2048 })
      return image.isEmpty() ? undefined : image.toPNG()
    } catch {
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  },
  askForMicrophone: () => systemPreferences.askForMediaAccess('microphone'),
  openMicrophoneSettings: () => shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'),
}
