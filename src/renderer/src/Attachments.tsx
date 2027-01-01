import type { FileRef } from '@shared/types'
import { X } from 'lucide-react'
import { useState } from 'react'
import { imageAddress } from './api'
import { FileIcon } from './FileIcon'
import { FilePreview } from './FilePreview'
import { kindOf } from './files/kinds'
import { cx, Modal } from './ui/kit'

export function Attachments({ files, onRemove }: { files: FileRef[]; onRemove?: (id: string) => void }) {
  const [shown, setShown] = useState<FileRef>()
  const [isOpen, setOpen] = useState(false)
  return (
    // Keep the draft previews on their own layer so Chromium doesn't resample them as the text changes.
    <div className={cx('flex gap-2', onRemove ? 'overflow-x-auto will-change-transform' : 'flex-wrap justify-end')}>
      {files.map((file) => (
        <div key={file.id} className="group/file relative shrink-0">
          <button
            type="button"
            title={file.name}
            className="block overflow-hidden rounded-xl border border-line"
            onClick={() => {
              setShown(file)
              setOpen(true)
            }}
          >
            {file.kind === 'image' ? (
              <img
                alt={file.name}
                decoding="async"
                src={imageAddress(file.id, file.images[0] ?? '')}
                className={onRemove ? 'h-14 w-17 object-cover' : 'max-h-39 min-h-14 max-w-62 min-w-14 object-cover'}
              />
            ) : (
              <span className={cx('flex h-14 max-w-60 items-center gap-2.5 bg-hover pl-2.5 text-left hover:bg-press', onRemove ? 'pr-8' : 'pr-4')}>
                <FileIcon name={file.name} />
                <span className="min-w-0 leading-tight">
                  <span className="block truncate font-medium">{file.name}</span>
                  <span className="mt-0.5 block text-xs text-muted">{kindOf(file.name).label}</span>
                </span>
              </span>
            )}
          </button>
          {onRemove && (
            <button
              type="button"
              aria-label={`Remove ${file.name}`}
              className="absolute top-1 right-1 grid size-5 place-items-center rounded-full bg-strong text-on-strong opacity-80 hover:opacity-100"
              onClick={() => onRemove(file.id)}
            >
              <X size={12} strokeWidth={2.5} />
            </button>
          )}
        </div>
      ))}
      <Modal isOpen={isOpen} onClose={() => setOpen(false)} label={shown?.name ?? 'File'} className="flex max-h-[86vh]! flex-col">
        {shown && <FilePreview file={shown} onClose={() => setOpen(false)} />}
      </Modal>
    </div>
  )
}
