// Runs next to the sound card and hands over mono sound at 16 kHz, 40 ms at a time.
declare const sampleRate: number
declare function registerProcessor(name: string, processor: new () => object): void
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}

const step = sampleRate / 16_000
const size = 640

class Microphone extends AudioWorkletProcessor {
  private position = 0
  private last = 0
  private lastSmooth = 0
  private chunk = new Float32Array(size)
  private filled = 0

  process([input]: Float32Array[][]) {
    const sound = input?.[0]
    if (!sound) return true
    // Averaging the neighbours takes off the high tones that 16 kHz can't hold.
    const smooth = sound.map((value, index) => (step < 2 ? value : ((sound[index - 1] ?? this.last) + value + (sound[index + 1] ?? value)) / 3))
    let position = this.position
    for (; position < sound.length - 1; position += step) {
      const index = Math.floor(position)
      const before = index < 0 ? this.lastSmooth : smooth[index] ?? 0
      this.chunk[this.filled++] = before + ((smooth[index + 1] ?? 0) - before) * (position - index)
      if (this.filled < size) continue
      this.port.postMessage(this.chunk, [this.chunk.buffer])
      this.chunk = new Float32Array(size)
      this.filled = 0
    }
    this.position = position - sound.length
    this.last = sound[sound.length - 1] ?? 0
    this.lastSmooth = smooth[sound.length - 1] ?? 0
    return true
  }
}

registerProcessor('microphone', Microphone)
