export type TimerMode = 'focus' | 'shortBreak' | 'longBreak';

export type NavSection = 'timer' | 'tasks' | 'history';

export type ThemeMode = 'light' | 'dark';

export type SoundChannelId = 'rain' | 'wind' | 'brown' | 'crackle';

export type SoundPresetId = 'rain-study' | 'deep-shield' | 'forest' | 'mute-all';

export interface SoundChannelState {
  id: SoundChannelId;
  label: string;
  description: string;
  volume: number; // 0 to 1
  enabled: boolean;
}

export interface TaskItem {
  id: string;
  title: string;
  category: string;
  estimatedRounds: number;
  completedRounds: number;
  completed: boolean;
  createdAt: string;
}

export interface FocusSession {
  id: string;
  taskId: string | null;
  taskTitle: string;
  mode: TimerMode;
  durationMinutes: number;
  completedAt: string;
}

export interface TimerDurations {
  focus: number;
  shortBreak: number;
  longBreak: number;
}

export interface DailySummary {
  minutes: number;
  rounds: number;
  pendingCount: number;
}

export interface CreateTaskPayload {
  title: string;
  category: string;
  estimatedRounds: number;
}
