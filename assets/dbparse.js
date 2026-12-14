// Minimal read-only SQLite table parser for the CodeBook.db shipped inside
// engineermodeservice_ah4em_euuk_P.apk (assets/CodeBook.db, table CODEBOOK(ID, CODE)).
// Handles: b-tree table pages (leaf 0x0D / interior 0x05), varints, record serial
// types, no-overflow small payloads, page 1 header offset. Enough for tiny static
// databases; not a general SQLite implementation.
export function parseCodebook(buf) {
  if (!(buf instanceof ArrayBuffer)) buf = new Uint8Array(buf).buffer; // accept Buffer/Uint8Array
  const dv = new DataView(buf);
  const pageSize = dv.getUint16(16);           // big-endian at offset 16
  const usable = pageSize;                      // no reserved bytes in SAIC images

  // --- varint decode ---
  function varint(p) {
    let v = 0;
    for (let i = 0; i < 9; i++) {
      const b = dv.getUint8(p + i);
      if (i === 8) return [ (v << 8) | b, p + 9 ];
      v = (v << 7) | (b & 0x7f);
      if (!(b & 0x80)) return [ v, p + i + 1 ];
    }
  }

  // --- record serial-type decode, returns [values, bytesRead] ---
  function decodeRecord(payload, start) {
    let [hdrLen, p] = varint(start);
    const hdrEnd = start + hdrLen;
    const types = [];
    while (p < hdrEnd) { const [t, np] = varint(p); types.push(t); p = np; }
    let dp = hdrEnd;
    const vals = types.map(t => {
      if (t === 0) return null;
      const sizes = { 1:1, 2:2, 3:3, 4:4, 5:6, 6:8, 7:8, 8:0, 9:0 };
      if (t in sizes) {
        let v = 0;
        if (t === 8) return 0;
        if (t === 9) return 1;
        const n = sizes[t];
        for (let i = 0; i < n; i++) v = (v << 8) | dv.getUint8(dp + i);
        if (t <= 5 && (dv.getUint8(dp) & 0x80)) v -= Math.pow(2, 8 * n); // signed
        dp += n;
        return v;
      }
      if (t >= 13 && (t & 1)) {                    // text
        const n = (t - 13) / 2;
        const s = new TextDecoder().decode(new Uint8Array(buf, dp, n));
        dp += n;
        return s;
      }
      if (t >= 12) {                               // blob
        const n = (t - 12) / 2;
        dp += n;
        return null;
      }
      throw new Error("serial type " + t);
    });
    return [vals, dp - start];
  }

  // --- walk a table b-tree, collect records ---
  const records = [];
  const seen = new Set();
  function walk(pageNo) {
    if (seen.has(pageNo)) return;
    seen.add(pageNo);
    const base = (pageNo - 1) * pageSize;
    const hdrOff = pageNo === 1 ? 100 : 0;
    const type = dv.getUint8(base + hdrOff);
    const nCells = dv.getUint16(base + hdrOff + 3);
    const cellPtrStart = base + hdrOff + (type === 0x05 ? 12 : 8);
    if (type === 0x0d) {                                        // leaf table
      for (let c = 0; c < nCells; c++) {
        const off = base + dv.getUint16(cellPtrStart + c * 2);
        let [plen, p] = varint(off);
        let [rowid, q] = varint(p);
        const [vals] = decodeRecord(q, q);
        records.push({ rowid, vals });
      }
    } else if (type === 0x05) {                                 // interior table
      for (let c = 0; c < nCells; c++) {
        const off = base + dv.getUint16(cellPtrStart + c * 2);
        walk(dv.getUint32(off));                                // 4-byte left child
      }
      walk(dv.getUint32(base + hdrOff + 8));                    // right-most child
    } else {
      throw new Error("unexpected page type " + type + " on page " + pageNo);
    }
  }

  // --- find CODEBOOK root page via sqlite_master (page 1) ---
  // sqlite_master cells: (type TEXT, name TEXT, tbl_name TEXT, rootpage INT, sql TEXT)
  // reuse the leaf walk but capture rootpage: simplest = walk page 1 manually
  const base = 0, hdrOff = 100;
  const nCells = dv.getUint16(base + hdrOff + 3);
  let rootpage = null;
  for (let c = 0; c < nCells; c++) {
    const off = base + dv.getUint16(base + hdrOff + 8 + c * 2);
    let [plen, p] = varint(off);
    let [rowid, q] = varint(p);
    const [vals] = decodeRecord(q, q);
    if (vals[1] === "CODEBOOK") rootpage = vals[3];
  }
  if (!rootpage) throw new Error("CODEBOOK table not found");

  walk(rootpage);

  const out = {};
  for (const { vals } of records) {
    if (vals.length >= 2 && vals[0] != null) out[String(vals[0])] = vals[1];
  }
  return out;
}

// --- the SAIC crypto: PIN = reverse(AES-decrypt(CODE)) minus trailing "SEA" ---
export async function pinFromCode(codeB64) {
  const b64u = codeB64.replace(/-/g, "+").replace(/_/g, "/");
  const raw = Uint8Array.from(atob(b64u + "==".slice((b64u.length + 2) % 4)), c => c.charCodeAt(0));
  const keyBytes = Uint8Array.from(atob("U2EyMDIxaWMxMXNBMDJpYw=="), c => c.charCodeAt(0));
  const iv = Uint8Array.from([32, 33, 17, 2, 32, 33, 17, 2, 32, 33, 17, 2, 32, 33, 17, 2]);
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-CBC" }, false, ["decrypt"]);
  const plainBuf = await crypto.subtle.decrypt({ name: "AES-CBC", iv }, key, raw);
  const plain = new Uint8Array(plainBuf);
  const pad = plain[plain.length - 1];
  const stripped = (pad >= 1 && pad <= 16) ? plain.slice(0, plain.length - pad) : plain;
  const s = new TextDecoder().decode(stripped);
  if (!s.endsWith("SEA")) throw new Error("unexpected plaintext: " + JSON.stringify(s));
  return s.slice(0, -3).split("").reverse().join("");
}

export async function decryptAll(codebook) {
  const pins = {};
  for (const [id, code] of Object.entries(codebook)) pins[id] = await pinFromCode(code);
  return pins;
}
