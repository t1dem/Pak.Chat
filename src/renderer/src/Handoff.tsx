import { type ModelChoice, modelName } from '@shared/types'
import { ArrowRight, ArrowRightLeft } from 'lucide-react'
import { findModel, useStore } from './store'
import { cx, ProviderLogo } from './ui/kit'

function Model({ choice }: { choice: ModelChoice }) {
  const name = useStore((state) => findModel(state, choice)?.name)
  return (
    <span className="flex items-center gap-1.5">
      <ProviderLogo provider={choice.provider} size={14} />
      {name ?? modelName(choice.model)}
    </span>
  )
}

export function Handoff({ from, to, isFaded }: { from: ModelChoice[]; to: ModelChoice; isFaded: boolean }) {
  return (
    <div className={cx('flex min-h-7.5 flex-wrap items-center justify-center gap-x-2 text-muted transition-opacity duration-150', isFaded && 'opacity-35')}>
      <ArrowRightLeft size={15} strokeWidth={1.7} />
      Context handoff
      {from.map((choice) => <Model key={choice.model} choice={choice} />)}
      <ArrowRight size={13} aria-label="to" />
      <Model choice={to} />
    </div>
  )
}
