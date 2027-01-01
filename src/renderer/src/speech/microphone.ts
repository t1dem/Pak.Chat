import worklet from './microphone.worklet.ts?worker&url'

/** The sound of the microphone as the recognition wants it. The model has learned from sound that nothing was done to. */
export async function openMicrophone(onSound: (sound: Float32Array) => void) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
  const context = new AudioContext()
  const close = () => {
    for (const track of stream.getTracks()) track.stop()
    void context.close()
  }
  try {
    await context.audioWorklet.addModule(worklet)
    const node = new AudioWorkletNode(context, 'microphone', { numberOfOutputs: 0 })
    node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => onSound(data)
    context.createMediaStreamSource(stream).connect(node)
    await context.resume()
  } catch (error) {
    close()
    throw error
  }
  return { close, stream }
}
