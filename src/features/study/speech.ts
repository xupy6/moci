export type SpeechAccent = 'uk' | 'us'

export function canSpeak(): boolean {
  if (typeof window === 'undefined') return false
  if (typeof SpeechSynthesisUtterance === 'undefined') return false
  return 'speechSynthesis' in window
}

/**
 * Browsers may refuse automatic playback until the user has interacted with
 * the page. Where the User Activation API exists, skip the first auto attempt
 * instead of letting the browser log a refusal; older browsers just try.
 */
export function canAutoSpeak(): boolean {
  if (typeof navigator === 'undefined') return false
  const activation = (
    navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }
  ).userActivation
  if (!activation) return true
  return Boolean(activation.hasBeenActive)
}

/**
 * Pronunciation is a progressive enhancement: browsers may block autoplay or
 * lack voices. Every failure is swallowed so a missing voice never interrupts
 * studying.
 */
export function speakWord(word: string, accent: SpeechAccent = 'us'): void {
  if (!canSpeak()) return
  const text = word.trim()
  if (!text) return
  try {
    const synth = window.speechSynthesis
    synth.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = accent === 'uk' ? 'en-GB' : 'en-US'
    utterance.rate = 0.92
    utterance.pitch = 1
    // Playback refusals are surfaced as error events; keep them quiet.
    utterance.onerror = () => undefined
    const voices = synth.getVoices()
    const target = utterance.lang.toLowerCase()
    const match =
      voices.find((voice) => voice.lang.toLowerCase() === target) ??
      voices.find((voice) => voice.lang.toLowerCase().replace('_', '-').startsWith(target))
    if (match) utterance.voice = match
    synth.speak(utterance)
  } catch {
    // Speech is optional; stay silent when the browser refuses.
  }
}

export function stopSpeaking(): void {
  if (!canSpeak()) return
  try {
    window.speechSynthesis.cancel()
  } catch {
    // ignore
  }
}
