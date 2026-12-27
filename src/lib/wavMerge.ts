/**
 * Splits long text (up to 900,000 characters) cleanly along paragraph / sentence
 * boundaries into natural TTS chunks.
 */
export function splitTextIntoTtsChunks(raw: string, maxChars = 2400): string[] {
  const cleaned = raw.trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const chunks: string[] = [];
  const paragraphs = cleaned.split(/\n{2,}/);
  let buf = '';

  const pushBuf = () => {
    const trimmed = buf.trim();
    if (trimmed) chunks.push(trimmed);
    buf = '';
  };

  for (const para of paragraphs) {
    const p = para.trim();
    if (!p) continue;
    if ((buf + '\n\n' + p).length <= maxChars) {
      buf = buf ? `${buf}\n\n${p}` : p;
      continue;
    }
    pushBuf();
    if (p.length <= maxChars) {
      buf = p;
      continue;
    }
    // Split oversized paragraph by sentence endings
    const sentences = p.split(/(?<=[.!?])\s+/);
    for (const s of sentences) {
      if ((buf + ' ' + s).length <= maxChars) {
        buf = buf ? `${buf} ${s}` : s;
      } else {
        pushBuf();
        if (s.length <= maxChars) {
          buf = s;
        } else {
          // Hard split on spaces as last resort
          let remaining = s;
          while (remaining.length > maxChars) {
            let cut = remaining.lastIndexOf(' ', maxChars);
            if (cut < maxChars * 0.4) cut = maxChars;
            chunks.push(remaining.slice(0, cut).trim());
            remaining = remaining.slice(cut).trim();
          }
          buf = remaining;
        }
      }
    }
  }
  pushBuf();
  return chunks;
}

export function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * Merges multiple WAV buffers (24kHz mono 16-bit LE RIFF returned by Gemini 3.8 TTS)
 * into a single playable, downloadable WAV Blob.
 */
export function mergeWavBuffers(buffers: Uint8Array[]): Blob {
  if (buffers.length === 0) return new Blob([], { type: 'audio/wav' });
  if (buffers.length === 1) {
    const copy = new Uint8Array(buffers[0].byteLength);
    copy.set(buffers[0]);
    return new Blob([copy], { type: 'audio/wav' });
  }

  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;

  const pcmParts: Uint8Array[] = [];
  let totalPcmLen = 0;

  buffers.forEach((buf, idx) => {
    const hasRiff =
      buf.byteLength >= 44 &&
      buf[0] === 0x52 && // R
      buf[1] === 0x49 && // I
      buf[2] === 0x46 && // F
      buf[3] === 0x46;   // F
    if (hasRiff && idx === 0) {
      const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      numChannels = view.getUint16(22, true) || 1;
      sampleRate = view.getUint32(24, true) || 24000;
      bitsPerSample = view.getUint16(34, true) || 16;
    }
    let dataStart = 0;
    if (hasRiff) {
      dataStart = 44;
      // Locate actual 'data' chunk cleanly in case extra chunks exist
      for (let pos = 12; pos + 8 < buf.byteLength; ) {
        const id =
          String.fromCharCode(buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]);
        const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
        const chunkLen = view.getUint32(pos + 4, true);
        if (id === 'data') {
          dataStart = pos + 8;
          break;
        }
        pos += 8 + chunkLen + (chunkLen % 2);
      }
    }
    const pcm = buf.subarray(dataStart);
    pcmParts.push(pcm);
    totalPcmLen += pcm.byteLength;
  });

  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const merged = new Uint8Array(44 + totalPcmLen);
  const view = new DataView(merged.buffer);

  const writeAscii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) merged[offset + i] = s.charCodeAt(i);
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + totalPcmLen, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, totalPcmLen, true);

  let offset = 44;
  for (const part of pcmParts) {
    merged.set(part, offset);
    offset += part.byteLength;
  }

  return new Blob([merged], { type: 'audio/wav' });
}
