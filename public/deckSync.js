export class DeckSyncController {
  /**
   * @param {Object} deckA - { audio: HTMLAudioElement, getBpm: () => number, onRateChange?: (key: 'A'|'B', rate: number) => void }
   * @param {Object} deckB - { audio: HTMLAudioElement, getBpm: () => number, onRateChange?: (key: 'A'|'B', rate: number) => void }
   */
  constructor(deckA, deckB) {
    this.deckA = deckA;
    this.deckB = deckB;
    this.master = 'A'; // 'A' o 'B'
    this.syncEnabled = false;
  }

  setMaster(deckKey) {
    if (deckKey === 'A' || deckKey === 'B') {
      this.master = deckKey;
      if (this.syncEnabled) {
        this.applySync();
        this.alignPhase();
      }
    }
  }

  toggleSync() {
    this.syncEnabled = !this.syncEnabled;
    if (this.syncEnabled) {
      this.applySync();
      this.alignPhase();
    } else {
      this.deckA.audio.playbackRate = 1;
      this.deckB.audio.playbackRate = 1;
      this.deckA.onRateChange?.('A', 1);
      this.deckB.onRateChange?.('B', 1);
    }
    return this.syncEnabled;
  }

  applySync() {
    const isAMaster = this.master === 'A';
    const masterDeck = isAMaster ? this.deckA : this.deckB;
    const slaveDeck = isAMaster ? this.deckB : this.deckA;
    const slaveKey = isAMaster ? 'B' : 'A';

    const masterBpm = Number(masterDeck.getBpm?.()) || 0;
    const slaveBpm = Number(slaveDeck.getBpm?.()) || 0;

    if (masterBpm <= 0 || slaveBpm <= 0) return;

    const masterRate = masterDeck.audio.playbackRate || 1;
    const effectiveMasterBpm = masterBpm * masterRate;
    const rawRate = effectiveMasterBpm / slaveBpm;
    const clampedRate = Math.max(0.75, Math.min(1.35, rawRate));

    slaveDeck.audio.playbackRate = clampedRate;
    slaveDeck.onRateChange?.(slaveKey, clampedRate);
    return clampedRate;
  }

  /**
   * Alinea la fase del beat del deck esclavo con el deck master
   * usando la duración de un beat (60 / BPM efectivo) en segundos.
   */
  alignPhase() {
    const isAMaster = this.master === 'A';
    const masterDeck = isAMaster ? this.deckA : this.deckB;
    const slaveDeck = isAMaster ? this.deckB : this.deckA;

    const masterAudio = masterDeck.audio;
    const slaveAudio = slaveDeck.audio;
    if (!masterAudio || !slaveAudio) return;

    const masterBpm = Number(masterDeck.getBpm?.()) || 0;
    const slaveBpm = Number(slaveDeck.getBpm?.()) || 0;
    if (masterBpm <= 0 || slaveBpm <= 0) return;

    const masterEffectiveBpm = masterBpm * (masterAudio.playbackRate || 1);
    const slaveEffectiveBpm = slaveBpm * (slaveAudio.playbackRate || 1);
    if (masterEffectiveBpm <= 0 || slaveEffectiveBpm <= 0) return;

    const masterBeatSec = 60 / masterEffectiveBpm;
    const slaveBeatSec = 60 / slaveEffectiveBpm;

    const masterCurrent = masterAudio.currentTime || 0;
    const slaveCurrent = slaveAudio.currentTime || 0;

    // Número de beats transcurridos en el master
    const masterBeatIndex = masterCurrent / masterBeatSec;
    const masterPhase = masterBeatIndex - Math.floor(masterBeatIndex);

    // Beat más cercano en el esclavo que comparta la misma fase
    const currentSlaveBeatFloat = slaveCurrent / slaveBeatSec;
    const baseBeat = Math.round(currentSlaveBeatFloat);
    let targetTime = (baseBeat + masterPhase) * slaveBeatSec;

    // Si quedó muy cerca del borde anterior/siguiente, tomar el más próximo
    if (targetTime < 0) targetTime += slaveBeatSec;

    const duration =
      Number.isFinite(slaveAudio.duration) && slaveAudio.duration > 0
        ? slaveAudio.duration
        : null;

    if (duration !== null) {
      targetTime = ((targetTime % duration) + duration) % duration;
    }

    slaveAudio.currentTime = Math.max(0, targetTime);
  }

  nudge(targetKey, deltaRate = 0.015, durationMs = 140) {
    const deck = targetKey === 'A' ? this.deckA : this.deckB;
    const audio = deck.audio;
    const previousRate = audio.playbackRate || 1;

    const nudgedRate = Math.max(0.6, Math.min(1.5, previousRate + deltaRate));
    audio.playbackRate = nudgedRate;
    deck.onRateChange?.(targetKey, nudgedRate);

    window.setTimeout(() => {
      if (this.syncEnabled) {
        this.applySync();
      } else {
        audio.playbackRate = previousRate;
        deck.onRateChange?.(targetKey, previousRate);
      }
    }, durationMs);
  }
}