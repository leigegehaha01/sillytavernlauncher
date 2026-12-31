import { computed, ref } from 'vue'
import '../../mobile/www/spring-offer.js'

export type SpringPhase = 'preview' | 'active' | 'ended'
declare global {
  interface Window {
    tavernSpring2027: {
      readonly rules: string
      readonly dates: string
      phase: (now?: number) => SpringPhase
      message: (phase: SpringPhase) => string
      watch: (fn: (phase: SpringPhase) => void) => () => void
    }
  }
}
export const springOffer = window.tavernSpring2027
export const springPhase = ref(springOffer.phase())
export const springFestivalActive = computed(() => springPhase.value !== 'ended')
export const springNotice = computed(() => springOffer.message(springPhase.value))
