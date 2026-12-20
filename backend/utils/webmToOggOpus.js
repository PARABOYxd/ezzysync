/**
 * Pure-JS remuxer that extracts raw Opus frames from browser-recorded WebM/EBML
 * (`audio/webm;codecs=opus`) and wraps them into a valid Ogg Opus (`audio/ogg; codecs=opus`)
 * container (RFC 3533 + RFC 7845) that WhatsApp mobile and Meta Cloud API accept natively.
 */

// Standard Ogg CRC-32 lookup table (polynomial 0x04C11DB7, non-reflected, MSB-first).
const OGG_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let r = i << 24;
    for (let j = 0; j < 8; j += 1) {
      r = (r & 0x80000000) !== 0 ? ((r << 1) ^ 0x04c11db7) >>> 0 : (r << 1) >>> 0;
    }
    table[i] = r >>> 0;
  }
  return table;
})();

function oggCrc32(buf) {
  let crc = 0;
  for (let i = 0; i < buf.length; i += 1) {
    crc = (((crc << 8) >>> 0) ^ OGG_CRC_TABLE[((crc >>> 24) ^ buf[i]) & 0xff]) >>> 0;
  }
  return crc >>> 0;
}

/** Reads an EBML element ID (keeping its VINT length marker bit). */
function readEbmlId(buf, pos) {
  if (pos >= buf.length) return null;
  const first = buf[pos];
  if (first === 0) return null;
  let len = 1;
  let mask = 0x80;
  while (len <= 4 && (first & mask) === 0) {
    len += 1;
    mask >>= 1;
  }
  if (len > 4 || pos + len > buf.length) return null;
  let value = 0;
  for (let i = 0; i < len; i += 1) {
    value = value * 256 + buf[pos + i];
  }
  return { id: value, length: len };
}

/** Reads an EBML VINT data size (stripping its marker bit; unknown = -1). */
function readEbmlVint(buf, pos, keepUnknown = true) {
  if (pos >= buf.length) return null;
  const first = buf[pos];
  if (first === 0) return null;
  let len = 1;
  let mask = 0x80;
  while (len <= 8 && (first & mask) === 0) {
    len += 1;
    mask >>= 1;
  }
  if (len > 8 || pos + len > buf.length) return null;

  let value = first & (mask - 1);
  let allOnes = value === mask - 1;
  for (let i = 1; i < len; i += 1) {
    const b = buf[pos + i];
    if (b !== 0xff) allOnes = false;
    value = value * 256 + b;
  }
  if (keepUnknown && allOnes) {
    return { value: -1, length: len };
  }
  return { value, length: len };
}

function readUint(buf, start, size) {
  let v = 0;
  for (let i = 0; i < size; i += 1) {
    v = v * 256 + buf[start + i];
  }
  return v;
}

const CONTAINER_IDS = new Set([
  0x18538067, // Segment
  0x1549a966, // Info
  0x1654ae6b, // Tracks
  0xae,       // TrackEntry
  0xe1,       // Audio
  0x1f43b675, // Cluster
  0xa0,       // BlockGroup
]);

/**
 * Extracts `{ codecPrivate, channels, packets }` from a WebM buffer containing Opus audio.
 */
function parseWebmOpus(buf) {
  const tracks = [];
  let currentTrack = null;
  const packets = [];

  function walk(start, end) {
    let pos = start;
    while (pos < end) {
      const idInfo = readEbmlId(buf, pos);
      if (!idInfo) break;
      pos += idInfo.length;

      const sizeInfo = readEbmlVint(buf, pos, true);
      if (!sizeInfo) break;
      pos += sizeInfo.length;

      const elemEnd = sizeInfo.value === -1 ? end : Math.min(end, pos + sizeInfo.value);

      if (idInfo.id === 0xae) {
        currentTrack = { number: null, codecId: '', codecPrivate: null, channels: 1 };
        tracks.push(currentTrack);
        walk(pos, elemEnd);
        currentTrack = null;
      } else if (CONTAINER_IDS.has(idInfo.id)) {
        walk(pos, elemEnd);
      } else if (currentTrack) {
        if (idInfo.id === 0xd7) {
          currentTrack.number = readUint(buf, pos, elemEnd - pos);
        } else if (idInfo.id === 0x86) {
          currentTrack.codecId = buf.toString('utf8', pos, elemEnd).replace(/\0+$/, '');
        } else if (idInfo.id === 0x63a2) {
          currentTrack.codecPrivate = buf.subarray(pos, elemEnd);
        } else if (idInfo.id === 0x9f) {
          currentTrack.channels = Math.max(1, readUint(buf, pos, elemEnd - pos));
        }
      } else if (idInfo.id === 0xa3 || idInfo.id === 0xa1) {
        // SimpleBlock (0xA3) or Block (0xA1)
        const trackVint = readEbmlVint(buf, pos, false);
        if (trackVint && pos + trackVint.length + 3 <= elemEnd) {
          const trackNumber = trackVint.value;
          const headerPos = pos + trackVint.length;
          const flags = buf[headerPos + 2];
          const lacing = (flags >> 1) & 0x03;
          const payloadStart = headerPos + 3;
          packets.push({ trackNumber, lacing, payload: buf.subarray(payloadStart, elemEnd) });
        }
      }

      if (sizeInfo.value === -1) break;
      pos = elemEnd;
    }
  }

  walk(0, buf.length);

  const opusTrack = tracks.find((t) => t.codecId === 'A_OPUS') || tracks[0];
  if (!opusTrack || (opusTrack.codecId && opusTrack.codecId !== 'A_OPUS')) {
    return null;
  }

  const audioPackets = [];
  for (const blk of packets) {
    if (opusTrack.number !== null && blk.trackNumber !== opusTrack.number) continue;
    const p = blk.payload;
    if (!p.length) continue;

    if (blk.lacing === 0) {
      audioPackets.push(p);
    } else if (blk.lacing === 2 && p.length > 1) {
      // Fixed-size lacing
      const count = p[0] + 1;
      const bodyLen = p.length - 1;
      const frameLen = Math.floor(bodyLen / count);
      for (let i = 0; i < count; i += 1) {
        const s = 1 + i * frameLen;
        audioPackets.push(p.subarray(s, i === count - 1 ? p.length : s + frameLen));
      }
    } else if (blk.lacing === 1 && p.length > 1) {
      // Xiph lacing
      const count = p[0] + 1;
      let cursor = 1;
      const sizes = [];
      for (let i = 0; i < count - 1 && cursor < p.length; i += 1) {
        let sz = 0;
        while (cursor < p.length) {
          const byte = p[cursor];
          cursor += 1;
          sz += byte;
          if (byte < 255) break;
        }
        sizes.push(sz);
      }
      for (const sz of sizes) {
        audioPackets.push(p.subarray(cursor, Math.min(p.length, cursor + sz)));
        cursor += sz;
      }
      if (cursor < p.length) audioPackets.push(p.subarray(cursor));
    }
  }

  if (!audioPackets.length) return null;

  return {
    codecPrivate: opusTrack.codecPrivate,
    channels: opusTrack.channels || 1,
    packets: audioPackets,
  };
}

/**
 * Computes total 48 kHz samples encoded by a single Opus packet (RFC 6716 Section 3).
 */
function getOpusPacketSamples(packet) {
  if (!packet || packet.length < 1) return 960;
  const toc = packet[0];
  const config = (toc >> 3) & 0x1f;

  let samplesPerFrame;
  if (config >= 16) {
    const code = config & 0x03;
    samplesPerFrame = code === 0 ? 120 : code === 1 ? 240 : code === 2 ? 480 : 960;
  } else if (config >= 12) {
    samplesPerFrame = (config & 0x01) === 0 ? 480 : 960;
  } else {
    const code = config & 0x03;
    samplesPerFrame = code === 0 ? 480 : code === 1 ? 960 : code === 2 ? 1920 : 2880;
  }

  const frameCode = toc & 0x03;
  let frameCount = 1;
  if (frameCode === 1 || frameCode === 2) {
    frameCount = 2;
  } else if (frameCode === 3 && packet.length >= 2) {
    frameCount = Math.max(1, packet[1] & 0x3f);
  }

  return frameCount * samplesPerFrame;
}

function buildOggPage({ headerType, granulePosition, serial, pageSeq, packets }) {
  const segments = [];
  for (const pkt of packets) {
    let remaining = pkt.length;
    while (remaining >= 255) {
      segments.push(255);
      remaining -= 255;
    }
    segments.push(remaining);
  }

  const payloadLen = packets.reduce((sum, p) => sum + p.length, 0);
  const headerLen = 27 + segments.length;
  const page = Buffer.allocUnsafe(headerLen + payloadLen);

  page.write('OggS', 0, 4, 'ascii');
  page[4] = 0; // stream_structure_version
  page[5] = headerType;
  page.writeBigUInt64LE(BigInt(granulePosition), 6);
  page.writeUInt32LE(serial >>> 0, 14);
  page.writeUInt32LE(pageSeq >>> 0, 18);
  page.writeUInt32LE(0, 22); // CRC placeholder
  page[26] = segments.length;

  for (let i = 0; i < segments.length; i += 1) {
    page[27 + i] = segments[i];
  }

  let offset = headerLen;
  for (const pkt of packets) {
    pkt.copy(page, offset);
    offset += pkt.length;
  }

  page.writeUInt32LE(oggCrc32(page), 22);
  return page;
}

function buildOpusHead(codecPrivate, channels) {
  if (codecPrivate && codecPrivate.length >= 19 && codecPrivate.toString('ascii', 0, 8) === 'OpusHead') {
    return Buffer.from(codecPrivate);
  }
  const head = Buffer.alloc(19);
  head.write('OpusHead', 0, 8, 'ascii');
  head[8] = 1; // version
  head[9] = Math.max(1, Math.min(255, channels || 1));
  head.writeUInt16LE(312, 10); // standard pre-skip at 48kHz
  head.writeUInt32LE(48000, 12); // input sample rate
  head.writeInt16LE(0, 16); // output gain
  head[18] = 0; // channel mapping family
  return head;
}

function buildOpusTags(vendor = 'EzzySync') {
  const vendorBuf = Buffer.from(vendor, 'utf8');
  const tags = Buffer.alloc(8 + 4 + vendorBuf.length + 4);
  tags.write('OpusTags', 0, 8, 'ascii');
  tags.writeUInt32LE(vendorBuf.length, 8);
  vendorBuf.copy(tags, 12);
  tags.writeUInt32LE(0, 12 + vendorBuf.length); // comment list count
  return tags;
}

/**
 * Converts a WebM/Opus Buffer into an Ogg/Opus Buffer.
 * Returns null if the input is not valid WebM Opus audio.
 */
function convertWebmOpusToOgg(webmBuffer) {
  if (!Buffer.isBuffer(webmBuffer) || webmBuffer.length < 16) return null;
  // Verify EBML header magic (0x1A45DFA3)
  if (webmBuffer.readUInt32BE(0) !== 0x1a45dfa3) return null;

  const parsed = parseWebmOpus(webmBuffer);
  if (!parsed || !parsed.packets.length) return null;

  const serial = (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;
  const opusHead = buildOpusHead(parsed.codecPrivate, parsed.channels);
  const opusTags = buildOpusTags();
  const preSkip = opusHead.readUInt16LE(10);

  const pages = [];
  let pageSeq = 0;
  pages.push(buildOggPage({ headerType: 0x02, granulePosition: 0n, serial, pageSeq: pageSeq++, packets: [opusHead] }));
  pages.push(buildOggPage({ headerType: 0x00, granulePosition: 0n, serial, pageSeq: pageSeq++, packets: [opusTags] }));

  let granule = BigInt(preSkip);
  let batch = [];
  let batchSegments = 0;

  for (let i = 0; i < parsed.packets.length; i += 1) {
    const pkt = parsed.packets[i];
    const segNeeded = Math.floor(pkt.length / 255) + 1;
    if (batch.length > 0 && (batch.length >= 25 || batchSegments + segNeeded > 255)) {
      pages.push(buildOggPage({
        headerType: 0x00,
        granulePosition: granule,
        serial,
        pageSeq: pageSeq++,
        packets: batch,
      }));
      batch = [];
      batchSegments = 0;
    }

    batch.push(pkt);
    batchSegments += segNeeded;
    granule += BigInt(getOpusPacketSamples(pkt));
  }

  if (batch.length > 0) {
    pages.push(buildOggPage({
      headerType: 0x04, // EOS
      granulePosition: granule,
      serial,
      pageSeq: pageSeq++,
      packets: batch,
    }));
  }

  return Buffer.concat(pages);
}

module.exports = { convertWebmOpusToOgg, parseWebmOpus, getOpusPacketSamples };
