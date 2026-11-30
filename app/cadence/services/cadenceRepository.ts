import type {
  CreateTaskPayload,
  FocusSession,
  SoundChannelState,
  TaskItem,
  ThemeMode,
  TimerDurations,
} from '../types/cadence';

export const DEFAULT_DURATIONS: TimerDurations = {
  focus: 25,
  shortBreak: 5,
  longBreak: 15,
};

export const INITIAL_SOUND_CHANNELS: SoundChannelState[] = [
  {
    id: 'rain',
    label: '细雨窗檐',
    description: '柔和粉红噪声滤波，模拟平稳雨声',
    volume: 0.45,
    enabled: false,
  },
  {
    id: 'wind',
    label: '林间微风',
    description: '低频调制的空气流动声，平缓思绪',
    volume: 0.35,
    enabled: false,
  },
  {
    id: 'brown',
    label: '深层褐噪',
    description: '低沉温暖的宽频屏蔽音，隔绝外界干扰',
    volume: 0.5,
    enabled: false,
  },
  {
    id: 'crackle',
    label: '暖炉微火',
    description: '低频底噪搭配轻柔木柴爆裂质感',
    volume: 0.3,
    enabled: false,
  },
];

export interface ICadenceRepository {
  // Tasks CRUD
  getTasks(): Promise<TaskItem[]>;
  createTask(payload: CreateTaskPayload): Promise<TaskItem>;
  updateTask(id: string, patch: Partial<Omit<TaskItem, 'id' | 'createdAt'>>): Promise<TaskItem | null>;
  deleteTask(id: string): Promise<void>;

  // Focus Sessions CRUD
  getSessions(): Promise<FocusSession[]>;
  createSession(session: Omit<FocusSession, 'id'>): Promise<FocusSession>;
  clearSessions(): Promise<void>;

  // Timer Durations
  getDurations(): Promise<TimerDurations>;
  saveDurations(durations: TimerDurations): Promise<TimerDurations>;

  // Theme Preference
  getTheme(): Promise<ThemeMode>;
  saveTheme(theme: ThemeMode): Promise<ThemeMode>;
}

export function createDefaultTasks(): TaskItem[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'task-1',
      title: '梳理本周产品迭代需求文档',
      category: '产品规划',
      estimatedRounds: 3,
      completedRounds: 1,
      completed: false,
      createdAt: now,
    },
    {
      id: 'task-2',
      title: '完成核心接口性能压测与日志排查',
      category: '工程开发',
      estimatedRounds: 4,
      completedRounds: 2,
      completed: false,
      createdAt: now,
    },
    {
      id: 'task-3',
      title: '阅读设计系统排版规范并整理笔记',
      category: '阅读学习',
      estimatedRounds: 2,
      completedRounds: 2,
      completed: true,
      createdAt: now,
    },
  ];
}

export function createDefaultSessions(): FocusSession[] {
  const now = Date.now();
  const hour = 3600 * 1000;
  const day = 24 * hour;
  return [
    {
      id: 'sess-1',
      taskId: 'task-3',
      taskTitle: '阅读设计系统排版规范并整理笔记',
      mode: 'focus',
      durationMinutes: 25,
      completedAt: new Date(now - 2 * hour).toISOString(),
    },
    {
      id: 'sess-2',
      taskId: 'task-2',
      taskTitle: '完成核心接口性能压测与日志排查',
      mode: 'focus',
      durationMinutes: 25,
      completedAt: new Date(now - 4 * hour).toISOString(),
    },
    {
      id: 'sess-3',
      taskId: 'task-1',
      taskTitle: '梳理本周产品迭代需求文档',
      mode: 'focus',
      durationMinutes: 25,
      completedAt: new Date(now - 1 * day - 3 * hour).toISOString(),
    },
    {
      id: 'sess-4',
      taskId: 'task-2',
      taskTitle: '完成核心接口性能压测与日志排查',
      mode: 'focus',
      durationMinutes: 25,
      completedAt: new Date(now - 2 * day - 5 * hour).toISOString(),
    },
    {
      id: 'sess-5',
      taskId: 'task-3',
      taskTitle: '阅读设计系统排版规范并整理笔记',
      mode: 'focus',
      durationMinutes: 25,
      completedAt: new Date(now - 3 * day - 2 * hour).toISOString(),
    },
  ];
}

/**
 * SSR-safe localStorage implementation of ICadenceRepository.
 * Replace this class with an HTTP/Nuxt $fetch repository when integrating a backend database.
 */
export class LocalStorageCadenceRepository implements ICadenceRepository {
  private readonly tasksKey: string;
  private readonly sessionsKey: string;
  private readonly durationsKey: string;
  private readonly themeKey: string;

  constructor(prefix = 'cadence_') {
    this.tasksKey = `${prefix}tasks_v1`;
    this.sessionsKey = `${prefix}sessions_v1`;
    this.durationsKey = `${prefix}durations_v1`;
    this.themeKey = `${prefix}theme_v1`;
  }

  private getStorage(): Storage | null {
    if (typeof window === 'undefined') return null;
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }

  private readJson<T>(key: string, fallback: () => T): T {
    const storage = this.getStorage();
    if (!storage) return fallback();
    try {
      const raw = storage.getItem(key);
      if (!raw) return fallback();
      return JSON.parse(raw) as T;
    } catch {
      return fallback();
    }
  }

  private writeJson<T>(key: string, value: T): void {
    const storage = this.getStorage();
    if (!storage) return;
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota or private mode storage errors
    }
  }

  private useEmptySeed(): boolean {
    return this.tasksKey.startsWith('task_library_');
  }

  public async getTasks(): Promise<TaskItem[]> {
    return this.readJson<TaskItem[]>(this.tasksKey, () =>
      this.useEmptySeed() ? [] : createDefaultTasks()
    );
  }

  public async createTask(payload: CreateTaskPayload): Promise<TaskItem> {
    const existing = await this.getTasks();
    const newTask: TaskItem = {
      id: `task-${Date.now()}`,
      title: payload.title,
      category: payload.category,
      estimatedRounds: payload.estimatedRounds,
      completedRounds: 0,
      completed: false,
      createdAt: new Date().toISOString(),
    };
    this.writeJson(this.tasksKey, [newTask, ...existing]);
    return newTask;
  }

  public async updateTask(
    id: string,
    patch: Partial<Omit<TaskItem, 'id' | 'createdAt'>>
  ): Promise<TaskItem | null> {
    const existing = await this.getTasks();
    let updated: TaskItem | null = null;
    const next = existing.map((item) => {
      if (item.id !== id) return item;
      updated = { ...item, ...patch };
      return updated;
    });
    if (updated) {
      this.writeJson(this.tasksKey, next);
    }
    return updated;
  }

  public async deleteTask(id: string): Promise<void> {
    const existing = await this.getTasks();
    this.writeJson(
      this.tasksKey,
      existing.filter((item) => item.id !== id)
    );
  }

  public async getSessions(): Promise<FocusSession[]> {
    return this.readJson<FocusSession[]>(this.sessionsKey, () =>
      this.useEmptySeed() ? [] : createDefaultSessions()
    );
  }

  public async createSession(session: Omit<FocusSession, 'id'>): Promise<FocusSession> {
    const existing = await this.getSessions();
    const newSession: FocusSession = {
      ...session,
      id: `sess-${Date.now()}`,
    };
    this.writeJson(this.sessionsKey, [newSession, ...existing]);
    return newSession;
  }

  public async clearSessions(): Promise<void> {
    this.writeJson<FocusSession[]>(this.sessionsKey, []);
  }

  public async getDurations(): Promise<TimerDurations> {
    const stored = this.readJson<Partial<TimerDurations>>(this.durationsKey, () => ({}));
    return { ...DEFAULT_DURATIONS, ...stored };
  }

  public async saveDurations(durations: TimerDurations): Promise<TimerDurations> {
    this.writeJson(this.durationsKey, durations);
    return durations;
  }

  public async getTheme(): Promise<ThemeMode> {
    const storage = this.getStorage();
    if (!storage) return 'light';
    try {
      const saved = storage.getItem(this.themeKey);
      return saved === 'dark' || saved === 'light' ? saved : 'light';
    } catch {
      return 'light';
    }
  }

  public async saveTheme(theme: ThemeMode): Promise<ThemeMode> {
    const storage = this.getStorage();
    if (storage) {
      try {
        storage.setItem(this.themeKey, theme);
      } catch {
        // Ignore storage errors
      }
    }
    return theme;
  }
}

export function createCadenceRepository(storagePrefix = 'cadence_'): ICadenceRepository {
  return new LocalStorageCadenceRepository(storagePrefix);
}
