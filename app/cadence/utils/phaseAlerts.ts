import type { TimerMode } from '../types/cadence';

let notificationPermissionRequested = false;
let titleFlashIntervalId: number | null = null;

export async function prepareNotificationsOnFirstStart(): Promise<void> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
  if (Notification.permission === 'granted' || Notification.permission === 'denied') return;
  if (notificationPermissionRequested) return;
  notificationPermissionRequested = true;
  try {
    await Notification.requestPermission();
  } catch {
    // ignore
  }
}

export function notifyPhaseComplete(completedMode: TimerMode): void {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;
  const body =
    completedMode === 'focus' ? '专注结束，该休息了' : '休息结束，可以继续专注';
  try {
    new Notification(body);
  } catch {
    // ignore
  }
}

export function flashDocumentTitle(alertText: string, durationMs = 8000): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const original = document.title;
  if (titleFlashIntervalId !== null) {
    window.clearInterval(titleFlashIntervalId);
    titleFlashIntervalId = null;
  }
  let showAlert = true;
  const started = Date.now();
  titleFlashIntervalId = window.setInterval(() => {
    if (Date.now() - started >= durationMs) {
      if (titleFlashIntervalId !== null) {
        window.clearInterval(titleFlashIntervalId);
        titleFlashIntervalId = null;
      }
      document.title = original;
      return;
    }
    document.title = showAlert ? alertText : original;
    showAlert = !showAlert;
  }, 500);
}