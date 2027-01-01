import type { ChatSummary } from '@shared/types'
import { api } from './api'
import { Confirm } from './ui/kit'

export const DeleteChat = ({ chat, isOpen, onClose }: { chat?: ChatSummary; isOpen: boolean; onClose: () => void }) => (
  <Confirm
    isOpen={isOpen}
    onClose={onClose}
    title={`Delete “${chat?.title}”?`}
    text="You can’t undo this action."
    action="Delete"
    onConfirm={() => chat && api.deleteChat(chat.id)}
  />
)
