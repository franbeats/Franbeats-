export class DeckFX {
  /**
   * @param {AudioContext} audioCtx - Contexto de audio compartido
   * @param {AudioNode} inputNode - Nodo de entrada (ej. GainNode de EQ/Trim del deck)
   * @param {AudioNode} outputNode - Nodo de salida hacia el siguiente paso (ej. AnalyserNode / Fader)
   */
  constructor(audioCtx, inputNode, outputNode) {
    this.ctx = audioCtx;
    this.enabled = false;
    this.effectType = 'filter'; // 'filter' | 'delay' | 'drive'
    this.mix = 0.5; // 0 = 100% seco (dry), 1 = 100% efecto (wet)

    // Nodos de mezcla Dry / Wet
    this.input = audioCtx.createGain();
    this.output = audioCtx.createGain();
    this.dryGain = audioCtx.createGain();
    this.wetGain = audioCtx.createGain();

    // 1. Filtro resonante (LP / HP)
    this.filter = audioCtx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 1800;
    this.filter.Q.value = 4;

    // 2. Delay / Echo con feedback controlado
    this.delay = audioCtx.createDelay(2.0);
    this.delay.delayTime.value = 0.375; // eco rítmico corto
    this.feedback = audioCtx.createGain();
    this.feedback.gain.value = 0.35;

    // 3. Drive / Saturación estilo VST
    this.shaper = audioCtx.createWaveShaper();
    this.shaper.curve = this._makeDriveCurve(25);
    this.shaper.oversample = '2x';

    // Bus interno de procesamiento del efecto seleccionado
    this.fxBus = audioCtx.createGain();

    this._wireNodes(inputNode, outputNode);
    this._updateMix();
  }

  _makeDriveCurve(amount = 25) {
    const samples = 44100;
    const curve = new Float32Array(samples);
    const k = amount;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }

  _wireNodes(inputNode, outputNode) {
    inputNode.connect(this.input);

    // Ruta seca directa
    this.input.connect(this.dryGain);
    this.dryGain.connect(this.output);

    // Ruta húmeda conmutable
    this.input.connect(this.fxBus);
    this.fxBus.connect(this.wetGain);
    this.wetGain.connect(this.output);

    this.output.connect(outputNode);
    this._rebuildEffectChain();
  }

  _rebuildEffectChain() {
    // Desconecta el bus interno para rearmar según el efecto activo
    try {
      this.fxBus.disconnect();
      this.filter.disconnect();
      this.delay.disconnect();
      this.feedback.disconnect();
      this.shaper.disconnect();
    } catch {
      // Ignora desconexiones previas limpias
    }

    // Reconecta la salida del bus hacia wetGain
    this.fxBus.connect(this.wetGain);

    if (!this.enabled) {
      this.fxBus.disconnect();
      this.fxBus.connect(this.wetGain);
      return;
    }

    this.fxBus.disconnect();

    if (this.effectType === 'filter') {
      this.fxBus.connect(this.filter);
      this.filter.connect(this.wetGain);
    } else if (this.effectType === 'delay') {
      this.fxBus.connect(this.delay);
      this.delay.connect(this.feedback);
      this.feedback.connect(this.delay);
      this.delay.connect(this.wetGain);
    } else if (this.effectType === 'drive') {
      this.fxBus.connect(this.shaper);
      this.shaper.connect(this.wetGain);
    }
  }

  _updateMix() {
    const now = this.ctx.currentTime;
    if (!this.enabled) {
      this.dryGain.gain.setTargetAtTime(1, now, 0.015);
      this.wetGain.gain.setTargetAtTime(0, now, 0.015);
      return;
    }

    const wet = Math.max(0, Math.min(1, Number(this.mix) || 0));
    const dry = 1 - wet * 0.5; // mantiene presencia al mezclar efecto
    this.dryGain.gain.setTargetAtTime(dry, now, 0.015);
    this.wetGain.gain.setTargetAtTime(wet, now, 0.015);
  }

  setEnabled(isEnabled) {
    this.enabled = Boolean(isEnabled);
    this._rebuildEffectChain();
    this._updateMix();
  }

  setEffect(type) {
    if (!['filter', 'delay', 'drive'].includes(type)) return;
    this.effectType = type;
    this._rebuildEffectChain();
    this._updateMix();
  }

  setMix(value) {
    this.mix = Math.max(0, Math.min(1, Number(value)));
    this._updateMix();
  }

  // Controles específicos por efecto
  setFilterParams({ type, frequency, Q } = {}) {
    const now = this.ctx.currentTime;
    if (type && ['lowpass', 'highpass', 'bandpass'].includes(type)) {
      this.filter.type = type;
    }
    if (typeof frequency === 'number') {
      this.filter.frequency.setTargetAtTime(frequency, now, 0.015);
    }
    if (typeof Q === 'number') {
      this.filter.Q.setTargetAtTime(Q, now, 0.015);
    }
  }

  setDelayParams({ time, feedback } = {}) {
    const now = this.ctx.currentTime;
    if (typeof time === 'number') {
      this.delay.delayTime.setTargetAtTime(Math.max(0.02, Math.min(2.0, time)), now, 0.015);
    }
    if (typeof feedback === 'number') {
      this.feedback.gain.setTargetAtTime(Math.max(0, Math.min(0.85, feedback)), now, 0.015);
    }
  }

  setDriveAmount(amount) {
    this.shaper.curve = this._makeDriveCurve(Math.max(0, Math.min(100, Number(amount) || 0)));
  }
}