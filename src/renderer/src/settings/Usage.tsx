import { modelName, type Provider, providerNames, providers, type UsageEntry } from '@shared/types'
import { type PointerEvent, type ReactNode, useEffect, useState } from 'react'
import { api } from '../api'
import { ProviderLogo, Spinner } from '../ui/kit'
import { Choice, Group } from './parts'

const ranges = [{ value: '1', name: '24 hours' }, { value: '7', name: '7 days' }, { value: '30', name: '30 days' }, { value: '90', name: '90 days' }] as const
type Range = (typeof ranges)[number]['value']
type Metric = 'cost' | 'tokens'

const colors: Record<Provider, string> = { claude: '#d97757', chatgpt: 'var(--text)' }
const types = [
  { id: 'input', name: 'Input', opacity: 0.55 }, { id: 'cacheRead', name: 'Cache read', opacity: 0.2 }, { id: 'cacheWrite', name: 'Cache write', opacity: 0.38 },
  { id: 'output', name: 'Output', opacity: 0.95 }, { id: 'search', name: 'Web search', opacity: 0.72 },
] as const

const dollars = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD' })
const counts = new Intl.NumberFormat('en', { notation: 'compact', maximumSignificantDigits: 3 })
const show: Record<Metric, (value: number) => string> = {
  cost: (value) => (value > 0 && value < 0.01 ? '<$0.01' : dollars.format(value)),
  tokens: (value) => counts.format(value),
}
const share = (part: number, whole: number) => {
  const percent = whole ? (part / whole) * 100 : 0
  return percent > 0 && percent < 0.1 ? '<0.1%' : `${percent.toFixed(percent === 100 ? 0 : 1)}%`
}

const sum = (values: object | undefined) => Object.values(values ?? {}).reduce<number>((total, value) => total + value, 0)
const valueOf = (entry: UsageEntry, metric: Metric) => sum(entry[metric])
const total = (entries: UsageEntry[], metric: Metric) => entries.reduce((all, entry) => all + valueOf(entry, metric), 0)

/** The beginnings of the hours or days that end with the current one. */
function periodsOf(range: Range) {
  const now = new Date()
  const isHourly = range === '1'
  const length = isHourly ? 24 : Number(range)
  return Array.from({ length }, (_, index) => {
    const back = length - 1 - index
    return isHourly
      ? new Date(now).setMinutes(0, 0, 0) - back * 3_600_000
      : new Date(now.getFullYear(), now.getMonth(), now.getDate() - back).getTime()
  })
}
const periodName = (time: number, range: Range) =>
  new Date(time).toLocaleString('en', range === '1' ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { month: 'short', day: 'numeric' })

export function Usage() {
  const [range, setRange] = useState<Range>('7')
  const [metric, setMetric] = useState<Metric>('cost')
  const [grouping, setGrouping] = useState<'model' | 'time'>('model')
  const [all, setAll] = useState<UsageEntry[]>()
  useEffect(() => void api.usage(periodsOf('90')[0] ?? 0).then(setAll, () => setAll([])), [])

  const periods = periodsOf(range)
  const entries = all?.filter((entry) => entry.hour >= (periods[0] ?? 0)) ?? []
  const hasUnknown = entries.some((entry) => !entry.cost)
  const whole = total(entries, metric)
  const ranked = providers.map((provider) => ({ provider, entries: entries.filter((entry) => entry.provider === provider) }))
    .filter((item) => item.entries.length).sort((a, b) => total(b.entries, metric) - total(a.entries, metric))
  const byPeriod = periods.map((start, index) => ({ start, entries: entries.filter(({ hour }) => hour >= start && hour < (periods[index + 1] ?? Infinity)) }))
  const byModel = [...Map.groupBy(entries, (entry) => entry.model)].map(([model, entries]) => ({ model, entries }))
    .sort((a, b) => total(b.entries, metric) - total(a.entries, metric))
  const byType = types.map((type) => ({
    ...type, value: entries.reduce((value, entry) => value + ((entry[metric] as Record<string, number> | undefined)?.[type.id] ?? 0), 0),
  })).filter(({ value }) => value > 0)
  const rows: { key: string; name: ReactNode; entries: UsageEntry[] }[] = grouping === 'model'
    ? byModel.map(({ model, entries }) => ({ key: model, name: <><ProviderLogo provider={entries[0]!.provider} size={14} />{modelName(model)}</>, entries }))
    : byPeriod.filter(({ entries }) => entries.length).reverse().map(({ start, entries }) => ({ key: String(start), name: periodName(start, range), entries }))
  const peak = Math.max(...rows.map(({ entries }) => total(entries, metric)))

  return (
    <>
      <div className="flex flex-wrap justify-between gap-2">
        <Choice label="Period" value={range} options={[...ranges]} onChange={setRange} />
        <Choice label="Show" value={metric} options={[{ value: 'cost', name: 'Cost' }, { value: 'tokens', name: 'Tokens' }]} onChange={setMetric} />
      </div>
      {!all && <div className="grid flex-1 place-items-center"><Spinner size={18} label="Loading" /></div>}
      {all && !entries.length && <p className="grid flex-1 place-items-center text-muted">Nothing was used in this time</p>}
      {entries.length > 0 && (
        <>
          <Group>
            <div className="p-3.5">
              <div className="text-[28px] leading-tight font-semibold tabular-nums">{show[metric](whole)}</div>
              {metric === 'cost' && (
                <p className="text-xs text-muted">
                  At API prices. With a plan you pay only for the plan.{hasUnknown && ' Models without a known price are left out.'}
                </p>
              )}
              <div className="mt-3.5 flex flex-col gap-2.5">
                {ranked.map(({ provider, entries }) => (
                  <div key={provider} className="flex items-center gap-2.5">
                    <span className="size-2 rounded-full" style={{ background: colors[provider] }} />
                    <ProviderLogo provider={provider} size={16} />
                    <span className="font-medium">{providerNames[provider]}</span>
                    <span className="flex-1 text-xs text-muted tabular-nums">
                      {share(total(entries, metric), whole)}{metric === 'cost' && ` · ${show.tokens(total(entries, 'tokens'))} tokens`}
                    </span>
                    <span className="font-medium tabular-nums">{show[metric](total(entries, metric))}</span>
                  </div>
                ))}
              </div>
            </div>
          </Group>
          <Group>
            <div className="p-3.5">
              <Chart
                title={`${range === '1' ? 'Hourly' : 'Daily'} ${metric}`}
                metric={metric}
                names={periods.map((time) => periodName(time, range))}
                lines={ranked.map(({ provider }) => ({
                  provider, values: byPeriod.map(({ entries }) => total(entries.filter((entry) => entry.provider === provider), metric)),
                }))}
              />
            </div>
          </Group>
          {byType.length > 0 && (
            <Group>
              <div className="p-3.5">
                <h4 className="mb-3 font-medium">{metric === 'cost' ? 'Cost' : 'Tokens'} by type</h4>
                <div className="flex h-2 gap-0.5 overflow-hidden rounded-full">
                  {byType.map(({ id, value, opacity }) => <span key={id} className="min-w-0.5 bg-text" style={{ flex: `${value / whole} 1 0`, opacity }} />)}
                </div>
                <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
                  {byType.map(({ id, name, value, opacity }) => (
                    <div key={id} className="flex items-center gap-1.5">
                      <span className="size-2 rounded-xs bg-text" style={{ opacity }} />
                      <dt className="text-muted">{name}</dt>
                      <dd className="tabular-nums">{show[metric](value)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </Group>
          )}
          <Group>
            <div className="p-3.5">
              <div className="mb-1.5 flex items-center justify-between">
                <h4 className="font-medium">Breakdown</h4>
                <Choice
                  label="Breakdown" value={grouping} onChange={setGrouping}
                  options={[{ value: 'model', name: 'Model' }, { value: 'time', name: range === '1' ? 'Hour' : 'Day' }]}
                />
              </div>
              <table className="w-full text-right tabular-nums [&_td]:border-t [&_td]:border-line [&_td]:py-2 [&_th]:py-1.5 [&_th]:text-xs [&_th]:font-normal [&_th]:text-muted">
                <thead><tr><th className="text-left">{grouping === 'model' ? 'Model' : range === '1' ? 'Hour' : 'Day'}</th><th className="w-20">Cost</th><th className="w-18">Share</th><th className="w-18">Tokens</th></tr></thead>
                <tbody>
                  {rows.map(({ key, name, entries }) => (
                    <tr key={key}>
                      <td className="text-left">
                        <span className="flex items-center gap-2">{name}</span>
                        <span className="mt-1 block h-0.5 rounded-full bg-muted/60" style={{ width: `${(total(entries, metric) / peak) * 80}%` }} />
                      </td>
                      <td className="font-medium">{entries.some(({ cost }) => cost) ? show.cost(total(entries, 'cost')) : '—'}</td>
                      <td className="text-muted">{entries.some((entry) => entry[metric]) ? share(total(entries, metric), whole) : '—'}</td>
                      <td className="text-muted">{show.tokens(total(entries, 'tokens'))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Group>
        </>
      )}
    </>
  )
}

const width = 500
const height = 130

/** Round numbers up to the peak, at most four steps of them. */
function scaleOf(peak: number) {
  const size = 10 ** Math.floor(Math.log10(peak / 4))
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * size).find((step) => step * 4 >= peak * 0.999) ?? peak / 4
  return Array.from({ length: Math.ceil(peak / step - 0.001) + 1 }, (_, index) => index * step)
}

/** A smooth line through all points that never goes above or below them. */
function curve(points: [x: number, y: number][]) {
  const slopes = points.slice(1).map(([x, y], index) => (y - points[index]![1]) / (x - points[index]![0]))
  const tangents = points.map((_, index) => {
    const before = slopes[index - 1] ?? 0
    const after = slopes[index] ?? 0
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after)
  })
  return points.map(([x, y], index) => {
    if (!index) return `M${x},${y}`
    const [fromX, fromY] = points[index - 1]!
    const third = (x - fromX) / 3
    return `C${fromX + third},${fromY + tangents[index - 1]! * third} ${x - third},${y - tangents[index]! * third} ${x},${y}`
  }).join('')
}

function Chart({ title, lines, names, metric }: { title: string; lines: { provider: Provider; values: number[] }[]; names: string[]; metric: Metric }) {
  const [hovered, setHovered] = useState<number>()
  const ticks = scaleOf(Math.max(...lines.flatMap(({ values }) => values)) || 1)
  const top = ticks.at(-1) ?? 1
  const x = (index: number) => (index / (names.length - 1)) * width
  const y = (value: number) => height - (value / top) * height
  const hover = (event: PointerEvent) => {
    const box = event.currentTarget.getBoundingClientRect()
    setHovered(Math.min(names.length - 1, Math.max(0, Math.round(((event.clientX - box.left) / box.width) * (names.length - 1)))))
  }
  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <h4 className="font-medium">{title}</h4>
        {/* What is under the pointer stands here, where it covers nothing. */}
        {hovered !== undefined && (
          <div className="flex gap-3.5 text-xs tabular-nums">
            <span className="text-muted">{names[hovered]}</span>
            {lines.map(({ provider, values }) => (
              <span key={provider} className="flex items-center gap-1.5 font-medium">
                <ProviderLogo provider={provider} size={12} />{show[metric](values[hovered] ?? 0)}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-x-2.5 text-xs text-muted tabular-nums">
        <div className="relative min-w-10 text-right">
          {/* The widest one holds the column open. */}
          <span className="invisible">{show[metric](top)}</span>
          {ticks.map((tick) => <span key={tick} className="absolute right-0 -translate-y-1/2" style={{ top: y(tick) }}>{tick ? show[metric](tick) : 0}</span>)}
        </div>
        <div className="relative" style={{ height }} onPointerMove={hover} onPointerLeave={() => setHovered(undefined)}>
          <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="size-full overflow-visible" role="img" aria-label={`${metric} over time`}>
            {ticks.map((tick) => <line key={tick} x2={width} y1={y(tick)} y2={y(tick)} stroke="var(--line)" vectorEffect="non-scaling-stroke" />)}
            {lines.toReversed().map(({ provider, values }) => {
              const line = curve(values.map((value, index) => [x(index), y(value)]))
              return (
                <g key={provider}>
                  <path d={`${line}L${width},${height}L0,${height}Z`} fill={colors[provider]} opacity={0.13} />
                  <path d={line} fill="none" stroke={colors[provider]} strokeWidth={1.75} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                </g>
              )
            })}
            {hovered !== undefined && <line x1={x(hovered)} x2={x(hovered)} y2={height} stroke="var(--faint)" vectorEffect="non-scaling-stroke" />}
          </svg>
          {hovered !== undefined && lines.map(({ provider, values }) => (
            <span
              key={provider} className="pointer-events-none absolute size-2 -translate-1/2 rounded-full"
              style={{ left: `${(x(hovered) / width) * 100}%`, top: y(values[hovered] ?? 0), background: colors[provider] }}
            />
          ))}
        </div>
        <span />
        <div className="mt-2 flex justify-between">
          {[0, Math.floor((names.length - 1) / 2), names.length - 1].map((index) => <span key={index}>{names[index]}</span>)}
        </div>
      </div>
    </>
  )
}
