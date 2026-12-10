export class DeckVisualizer {
  constructor(audioCtx, sourceNode, canvas, audioElement) {
    this.ctx = audioCtx;
    this.canvas = canvas;
    this.canvasCtx = canvas?.getContext('2d') || null;
    this.audio = audioElement;

    this.analyser = audioCtx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.minDecibels = -90;
    this.analyser.maxDecibels = -10;
    this.analyser.smoothingTimeConstant = 0.78;

    try {
      sourceNode.connect(this.analyser);
    } catch (err) {
      console.warn('No se pudo conectar sourceNode al analyser:', err);
    }

    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    this.waveformPeaks = [];
    this._rafId = null;

    this._bindClickToSeek();
    this._startLoop();
  }

  _syncCanvasSize() {
    if (!this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const targetW = Math.max(1, Math.floor(rect.width || this.canvas.width || 400));
    const targetH = Math.max(1, Math.floor(rect.height || this.canvas.height || 120));
    if (this.canvas.width !== targetW) this.canvas.width = targetW;
    if (this.canvas.height !== targetH) this.canvas.height = targetH;
  }

  async loadWaveformFromUrl(url) {
    this.waveformPeaks = [];
    if (!url) return;

    try {
      const response = await fetch(url, { mode: 'cors' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const arrayBuffer = await response.arrayBuffer();
      const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer);
      const channelData = audioBuffer.getChannelData(0);
      const bars = 120;
      const blockSize = Math.floor(channelData.length / bars) || 1;
      const peaks = [];

      for (let i = 0; i < bars; i++) {
        let max = 0;
        const start = i * blockSize;
        const end = Math.min(start + blockSize, channelData.length);
        for (let j = start; j < end; j++) {
          const val = Math.abs(channelData[j]);
          if (val > max) max = val;
        }
        peaks.push(max);
      }

      this.waveformPeaks = peaks;
    } catch {
      this.waveformPeaks = Array.from({ length: 120 }, (_, i) => {
        const wave = Math.abs(Math.sin(i * 0.14) * Math.cos(i * 0.04));
        return 0.2 + wave * 0.65;
      });
    }
  }

  _bindClickToSeek() {
    if (!this.canvas) return;
    this.canvas.addEventListener('click', (event) => {
      if (!this.audio || !Number.isFinite(this.audio.duration) || this.audio.duration <= 0) {
        return;
      }
      const rect = this.canvas.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
      this.audio.currentTime = ratio * this.audio.duration;
    });
  }

  _getBarColor(ratio) {
    if (ratio < 0.25) return '#ff4d4d';
    if (ratio < 0.65) return '#ffb84d';
    return '#4deeea';
  }

  _drawFrame() {
    try {
      if (this.canvas && this.canvasCtx) {
        this._syncCanvasSize();
        const width = this.canvas.width;
        const height = this.canvas.height;
        const ctx = this.canvasCtx;

        ctx.fillStyle = '#0d0f14';
        ctx.fillRect(0, 0, width, height);

        const waveHeight = Math.floor(height * 0.44);
        const specTop = waveHeight + 6;
        const specHeight = Math.max(12, height - specTop - 4);

        // Forma de onda superior
        if (this.waveformPeaks.length > 0) {
          const barWidth = width / this.waveformPeaks.length;
          const progress =
            this.audio && Number.isFinite(this.audio.duration) && this.audio.duration > 0
              ? this.audio.currentTime / this.audio.duration
              : 0;

          for (let i = 0; i < this.waveformPeaks.length; i++) {
            const peak = this.waveformPeaks[i];
            const h = Math.max(3, peak * (waveHeight - 6));
            const x = i * barWidth;
            const y = (waveHeight - h) / 2;
            const played = i / this.waveformPeaks.length <= progress;

            ctx.fillStyle = played ? '#00e5ff' : '#2d3548';
            ctx.fillRect(x, y, Math.max(1, barWidth - 1), h);
          }

          const playheadX = progress * width;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(playheadX, 0, 2, waveHeight);
        }

        // Separador
        ctx.fillStyle = '#1f2636';
        ctx.fillRect(0, waveHeight + 2, width, 1);

        // Espectrómetro inferior
        if (this.ctx && this.ctx.state === 'running') {
          this.analyser.getByteFrequencyData(this.freqData);
        } else {
          this.freqData.fill(0);
        }

        const bins = Math.min(this.freqData.length, 64);
        const slotWidth = width / bins;

        for (let i = 0; i < bins; i++) {
          const norm = Math.min(1, (this.freqData[i] / 255) * 1.4);
          const barH = Math.max(3, norm * specHeight);
          const x = i * slotWidth;
          const y = specTop + (specHeight - barH);

          ctx.fillStyle = this._getBarColor(i / bins);
          ctx.fillRect(x, y, Math.max(1.5, slotWidth - 1.5), barH);
        }
      }
    } catch (err) {
      console.warn('Error dibujando visualizador:', err);
    }

    this._rafId = requestAnimationFrame(() => this._drawFrame());
  }

  _startLoop() {
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._drawFrame();
  }

  destroy() {
    if (this._rafId) cancelAnimationFrame(this._rafId);
  }
}