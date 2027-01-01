import { type Provider, providerNames, toolNames } from '@shared/types'

/** Programs wrap the message of their server in its raw answer: API Error: 400 {"error":{"message":"…"}} */
function unwrap(error: string) {
  const inner = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(error)?.[1]
  const text = inner === undefined ? error.replace(/^API Error:\s*(\d{3}\s*)?/, '') : inner.replace(/\\n/g, '\n').replace(/\\(.)/g, '$1')
  return text.trim()
}

const isSignedOut = (error: string) => /not logged in|\/login|log ?in again|unauthorized|authenticat|\b401\b/i.test(error)

/**
 * Says what happened in the first line and what to do about it below. The programs write for people
 * at a terminal, and their commands don't exist here.
 */
export function explainError(provider: Provider, error: string) {
  const name = providerNames[provider]
  const say = (title: string, advice: string) => ({ text: `${title}\n${advice}`, isSignedOut: false })
  if (error === 'not installed') return say(`${toolNames[provider]} is not installed`, `${name} answers through it. Settings shows how to install it.`)
  if (isSignedOut(error)) return { ...say(`You are signed out of ${name}`, 'Sign in again in Settings, then retry.'), isSignedOut: true }
  if (/prompt is too long|context (window|length|limit)|too many total text|maximum context/i.test(error)) {
    return say('This chat is too long for the model', 'Start a new chat, or send the message without its large files.')
  }
  if (/(hit|reached|exceeded) your [\w\s-]*limit|usage limit|out of (usage|credits)|credit balance/i.test(error)) {
    const reset = /(?:resets?|try again)\s+((?:at|in|on)\s+)?([^·.\n|]+)/i.exec(unwrap(error))
    return say(`You have reached your ${name} limit`, reset
      ? `It resets ${reset[1] ?? ''}${reset[2]?.trim()}. Until then you can continue with another model.`
      : 'Continue with another model, or wait until it resets.')
  }
  if (/overloaded|at capacity|temporarily|too many requests|rate.?limit|internal server error|\b(429|500|502|503|504|529)\b/i.test(error)) {
    return say(`${name} is overloaded right now`, 'Wait a minute, then retry.')
  }
  if (/unable to connect|connection (error|refused|reset|closed)|stream disconnected|fetch failed|timed? ?out|network|\bE(CONN|NOTFOUND|TIMEDOUT|AI_AGAIN|HOSTUNREACH)/i.test(error)) {
    return say(`Couldn’t reach ${name}`, 'Check your internet connection, then retry.')
  }
  const text = unwrap(error)
  if (!text) return say(`${name} stopped unexpectedly`, 'Retry to get the answer.')
  return say(`${name} couldn’t answer`, text.length > 400 ? `${text.slice(0, 400)}…` : text)
}
