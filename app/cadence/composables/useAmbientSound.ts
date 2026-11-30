import { computed, onUnmounted, ref } from 'vue';
import type { SoundChannelId, SoundChannelState, SoundPresetId } from '../types/cadence';
import { INITIAL_SOUND_CHANNELS } from '../services/cadenceRepository';
import { createAmbientSoundEngine } from '../utils/soundEngine';

export function useAmbientSound() {
  const engine = createAmbientSoundEngine();
  const channels = ref<SoundChannelState[]>(
    INITIAL_SOUND_CHANNELS.map((ch) => ({ ...ch }))
  );
  const isMasterMuted = ref<boolean>(false);

  const activeChannelCount = computed(
    () => channels.value.filter((ch) => ch.enabled).length
  );

  const toggleChannel = (id: SoundChannelId) => {
    channels.value = channels.value.map((ch) => {
      if (ch.id !== id) return ch;
      const nextEnabled = !ch.enabled;
      engine.setChannel(id, nextEnabled, ch.volume);
      return { ...ch, enabled: nextEnabled };
    });
  };

  const setChannelVolume = (id: SoundChannelId, volume: number) => {
    const clamped = Math.min(1, Math.max(0, volume));
    channels.value = channels.value.map((ch) => {
      if (ch.id !== id) return ch;
      if (ch.enabled) {
        engine.setChannel(id, true, clamped);
      }
      return { ...ch, volume: clamped };
    });
  };

  const toggleMasterMute = () => {
    const nextMuted = !isMasterMuted.value;
    isMasterMuted.value = nextMuted;
    engine.setMasterMuted(nextMuted);
  };

  const applyPreset = (preset: SoundPresetId) => {
    const config: Record<SoundChannelId, { enabled: boolean; volume: number }> = {
      rain: { enabled: false, volume: 0.45 },
      wind: { enabled: false, volume: 0.35 },
      brown: { enabled: false, volume: 0.5 },
      crackle: { enabled: false, volume: 0.3 },
    };

    if (preset === 'rain-study') {
      config.rain = { enabled: true, volume: 0.5 };
      config.crackle = { enabled: true, volume: 0.35 };
    } else if (preset === 'deep-shield') {
      config.brown = { enabled: true, volume: 0.6 };
    } else if (preset === 'forest') {
      config.wind = { enabled: true, volume: 0.5 };
      config.rain = { enabled: true, volume: 0.25 };
    }

    if (isMasterMuted.value && preset !== 'mute-all') {
      isMasterMuted.value = false;
      engine.setMasterMuted(false);
    }

    channels.value = channels.value.map((ch) => {
      const target = config[ch.id];
      engine.setChannel(ch.id, target.enabled, target.volume);
      return { ...ch, enabled: target.enabled, volume: target.volume };
    });
  };

  const wakeAudioForTimer = () => {
    engine.wakeAudioContext();
  };

  const playCompletionChime = () => {
    engine.playCompletionChime();
  };

  onUnmounted(() => {
    engine.dispose();
  });

  return {
    channels,
    isMasterMuted,
    activeChannelCount,
    toggleChannel,
    setChannelVolume,
    toggleMasterMute,
    applyPreset,
    wakeAudioForTimer,
    playCompletionChime,
  };
}
