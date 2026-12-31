export interface SpringSplashOptions {
  canvas?: HTMLCanvasElement | null
  go?: HTMLButtonElement | null
  skip?: HTMLButtonElement | null
  onRecharge?: () => void
  onSkip?: () => void
}

export declare function startSpringSplash(options?: SpringSplashOptions): { stop: () => void }
