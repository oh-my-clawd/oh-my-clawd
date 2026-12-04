import { coldAfterMinutes, coldWarnTokens, minuteMs } from './words.ts'

export const coldAfterMs = coldAfterMinutes * minuteMs

export function showIdleWarning(now: number, lastTurnEnd: number | undefined, turnRunning: boolean, tokens: number | undefined): boolean {
  return !turnRunning && lastTurnEnd !== undefined && now - lastTurnEnd >= coldAfterMs
    && tokens !== undefined && tokens >= coldWarnTokens
}
