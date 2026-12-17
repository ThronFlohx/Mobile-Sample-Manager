// share.js — Samples teilen: per QR-Code (direkte Verbindung über WebRTC) oder als Kit-Datei
//
// Ablauf QR:  Sender zeigt Code A (Angebot) → Empfänger scannt ihn und zeigt Code B (Antwort)
//             → Sender scannt Code B → direkte Verbindung → Samples werden übertragen.
// Ein Kit ist intern eine kleine e2sSample.all mit den ausgewählten Samples.
import * as E from './e2s.js';
import * as P from './pitch.js';
import { insertSamples } from './library.js';
import { lib } from './state.js';
import { $, esc, fmtSec, toast, busy, modal, alertDialog, ic, switchRow } from './ui.js';
import { saveFile } from './store.js';
import qrcode from './vendor/qrcode.mjs';

const PREFIX = 'MSM1:';
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }];
const CHUNK = 16 * 1024;
const fmtSec1 = (s) => s.toFixed(1).replace('.', ',') + ' s';

// ---------------------------------------------------------------- Kit
export function buildKit(ss) {
  return E.buildAll(ss, E.fmtTemplateFrom(lib.samples) || E.fmtTemplateFrom(ss));
}
export function parseKit(buffer) {
  const { samples } = E.parseAll(buffer instanceof ArrayBuffer ? buffer : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
  if (!samples.length) throw new Error('Keine Samples gefunden.');
  return samples;
}
const kitName = (ss) => (ss.length === 1 ? E.sanitizeName(ss[0].name).trim().replace(/\s+/g, '_') || 'Sample' : `${ss.length}-Samples`) + '.msmkit';

// ---------------------------------------------------------------- Code <-> Text
const b64u = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = (t) => { const s = atob(t.replace(/-/g, '+').replace(/_/g, '/')); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
async function pipe(u8, stream) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(stream)).arrayBuffer()); }

/** Nur das Nötigste aus der SDP behalten (macht den QR-Code kleiner) */
function slimSdp(sdp) {
  const keep = /^(v=|o=|s=|t=|a=group|a=msid-semantic|m=|c=|a=ice-ufrag|a=ice-pwd|a=fingerprint|a=setup|a=mid|a=sctp-port|a=max-message-size|a=candidate)/;
  return sdp.split(/\r?\n/).filter((l) => keep.test(l)).filter((l) => !/ tcp /i.test(l) || !/^a=candidate/.test(l))
    .map((l) => (l.startsWith('a=candidate') ? l.replace(/ raddr \S+ rport \d+/, '').replace(/ generation \d+.*$/, '') : l))
    .join('\r\n') + '\r\n';
}

export async function encodeCode(kind, sdp) {
  const raw = new TextEncoder().encode(slimSdp(sdp));
  if (typeof CompressionStream !== 'undefined') {
    try { return `${PREFIX}${kind}z:${b64u(await pipe(raw, new CompressionStream('deflate-raw')))}`; } catch (e) { /* unkomprimiert */ }
  }
  return `${PREFIX}${kind}p:${b64u(raw)}`;
}
export async function decodeCode(text) {
  const t = String(text || '').trim().replace(/\s+/g, '');
  const m = /^MSM1:([OA])([zp]):([A-Za-z0-9_-]+)$/.exec(t);
  if (!m) throw new Error('Das ist kein gültiger Teilen-Code.');
  let u8 = unb64u(m[3]);
  if (m[2] === 'z') u8 = await pipe(u8, new DecompressionStream('deflate-raw'));
  return { kind: m[1], sdp: new TextDecoder().decode(u8) };
}

// ---------------------------------------------------------------- QR-Bild
export function qrSvg(text) {
  const q = qrcode(0, 'L');
  q.addData(text);
  q.make();
  const n = q.getModuleCount(), m = 3;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="qr" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges" role="img" aria-label="QR-Code"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

// ---------------------------------------------------------------- WebRTC
function waitIce(pc, ms = 3000) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((res) => {
    const t = setTimeout(res, ms);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
  });
}
const hasRtc = () => typeof RTCPeerConnection !== 'undefined';

async function sendBytes(dc, bytes, onProgress) {
  dc.bufferedAmountLowThreshold = 256 * 1024;
  dc.send(JSON.stringify({ t: 'kit', size: bytes.length }));
  for (let off = 0; off < bytes.length; off += CHUNK) {
    if (dc.readyState !== 'open') throw new Error('Verbindung getrennt');
    if (dc.bufferedAmount > 2 * 1024 * 1024) await new Promise((r) => { dc.onbufferedamountlow = () => { dc.onbufferedamountlow = null; r(); }; });
    dc.send(bytes.subarray(off, Math.min(bytes.length, off + CHUNK)));
    onProgress(Math.min(1, (off + CHUNK) / bytes.length));
  }
  dc.send(JSON.stringify({ t: 'end' }));
}

function receiveBytes(dc, onProgress) {
  return new Promise((resolve, reject) => {
    let size = 0, got = 0, buf = null;
    dc.binaryType = 'arraybuffer';
    dc.onmessage = (e) => {
      if (typeof e.data === 'string') {
        const msg = JSON.parse(e.data);
        if (msg.t === 'kit') { size = msg.size; buf = new Uint8Array(size); got = 0; onProgress(0); }
        if (msg.t === 'end') {
          if (!buf || got !== size) return reject(new Error('Übertragung unvollständig'));
          try { dc.send(JSON.stringify({ t: 'ok' })); } catch (err) { /* egal */ }
          resolve(buf);
        }
        return;
      }
      const u8 = new Uint8Array(e.data);
      if (!buf || got + u8.length > size) return reject(new Error('Unerwartete Daten'));
      buf.set(u8, got); got += u8.length;
      onProgress(got / size);
    };
    dc.onclose = () => { if (!buf || got !== size) reject(new Error('Verbindung getrennt')); };
  });
}

// ---------------------------------------------------------------- Scanner
let jsqrLoading = null;
function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  jsqrLoading ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = new URL('./vendor/jsQR.js', import.meta.url).href;
    s.onload = () => res(window.jsQR);
    s.onerror = () => rej(new Error('QR-Scanner konnte nicht geladen werden'));
    document.head.appendChild(s);
  });
  return jsqrLoading;
}

/** Kamera-Scanner (mit Einfügen-Feld als Ausweg). Liefert den Code-Text oder null. */
export function scanCode({ title, hint, expect }) {
  let stream = null, stop = false;
  const wrong = expect === 'O' ? 'Das ist ein Antwort-Code. Scanne den Code, den dein Freund zuerst zeigt.' : 'Das ist ein Angebots-Code. Scanne den Code, den dein Freund jetzt zeigt.';
  const cleanup = () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  return modal({
    title,
    html: `<p class="muted small">${hint}</p>
      <div class="scanner"><video id="scVideo" playsinline muted></video><div class="scan-frame"></div><div class="scan-status" id="scStatus">Kamera wird gestartet …</div></div>
      <details class="paste" id="scPasteBox"><summary>Code stattdessen einfügen</summary>
        <textarea id="scPaste" rows="3" placeholder="MSM1:…" spellcheck="false" autocapitalize="off"></textarea>
        <button class="btn small" id="scPasteOk">Übernehmen</button></details>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }],
    onOpen: (b, close) => {
      const done = (v) => { cleanup(); close(v); };
      const status = (t) => { const el = $('#scStatus', b); if (el) el.textContent = t; };
      const accept = (text) => {
        const t = String(text).trim();
        if (!t.startsWith(PREFIX)) { status('Kein Mobile-Sample-Manager-Code'); return false; }
        if (t[PREFIX.length] !== expect) { status(wrong); return false; }
        done(t); return true;
      };
      $('#scPasteOk', b).onclick = () => { if (!accept($('#scPaste', b).value)) $('#scPaste', b).classList.add('err'); };
      (async () => {
        if (!navigator.mediaDevices?.getUserMedia) { status('Keine Kamera verfügbar – füge den Code unten ein.'); $('#scPasteBox', b).open = true; return; }
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
        } catch (e) { status('Kamera nicht erlaubt – füge den Code unten ein.'); $('#scPasteBox', b).open = true; return; }
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        const video = $('#scVideo', b);
        video.srcObject = stream;
        await video.play().catch(() => {});
        status('Halte die Kamera auf den QR-Code');
        let detect;
        try {
          if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
            const det = new window.BarcodeDetector({ formats: ['qr_code'] });
            detect = async () => (await det.detect(video))[0]?.rawValue;
          }
        } catch (e) { detect = null; }
        if (!detect) {
          const jsQR = await loadJsQR();
          const cv = document.createElement('canvas');
          const cx = cv.getContext('2d', { willReadFrequently: true });
          detect = async () => {
            const w = video.videoWidth, h = video.videoHeight;
            if (!w) return null;
            const k = Math.min(1, 720 / Math.max(w, h));
            cv.width = Math.round(w * k); cv.height = Math.round(h * k);
            cx.drawImage(video, 0, 0, cv.width, cv.height);
            const img = cx.getImageData(0, 0, cv.width, cv.height);
            return jsQR(img.data, cv.width, cv.height, { inversionAttempts: 'attemptBoth' })?.data;
          };
        }
        while (!stop) {
          try { const v = await detect(); if (v && accept(v)) return; } catch (e) { /* weiter */ }
          await new Promise((r) => setTimeout(r, 150));
        }
      })();
    },
  }).finally(cleanup); // Kamera aus, egal wie der Dialog geschlossen wird
}

// ---------------------------------------------------------------- Code anzeigen
function showCode({ title, code, steps, buttons, onOpen }) {
  return modal({
    title,
    html: `<div class="qr-card">${qrSvg(code)}</div>
      <ol class="steps">${steps.map((s) => `<li>${s}</li>`).join('')}</ol>
      <div class="qr-tools"><button class="btn small plain" id="qrCopy">${ic('copy')}Code kopieren</button></div>
      <div class="share-status" id="shStatus"></div>`,
    buttons,
    onOpen: (b, close) => {
      $('#qrCopy', b).onclick = async () => {
        try { await navigator.clipboard.writeText(code); toast('Code kopiert'); } catch (e) { toast('Kopieren nicht möglich'); }
      };
      onOpen?.(b, close);
    },
  });
}

function progressHtml(label, p) {
  return `<div class="prog-label">${label}</div><div class="prog"><i style="width:${Math.round(p * 100)}%"></i></div>`;
}

// ---------------------------------------------------------------- Senden
export async function shareFile(ss) {
  if (!ss.length) return;
  const bytes = buildKit(ss);
  const r = await saveFile(bytes, kitName(ss), 'application/octet-stream');
  if (r !== 'aborted') toast(`Kit mit ${ss.length} Sample${ss.length > 1 ? 's' : ''} erstellt – Freund öffnet es über Menü → Samples empfangen`, 3800);
}

export async function shareQR(ss) {
  if (!ss.length) return;
  if (!hasRtc()) {
    if (await modal({ title: 'QR-Teilen nicht verfügbar', html: '<p>Dieser Browser unterstützt keine Direktverbindung. Du kannst die Samples stattdessen als Kit-Datei verschicken.</p>', buttons: [{ label: 'Abbrechen', value: false, cls: 'ghost' }, { label: 'Als Datei teilen', value: true, cls: 'primary' }] })) shareFile(ss);
    return;
  }
  const bytes = buildKit(ss);
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const dc = pc.createDataChannel('kit', { ordered: true });
  dc.binaryType = 'arraybuffer';
  let code;
  try {
    await busy('Erzeuge QR-Code …', async () => {
      await pc.setLocalDescription(await pc.createOffer());
      await waitIce(pc);
      code = await encodeCode('O', pc.localDescription.sdp);
    });
  } catch (e) { pc.close(); return alertDialog('Fehler', esc(e.message || String(e))); }

  const sec = E.bytesToSec(ss.reduce((a, s) => a + E.sampleBytes(s), 0));
  const go = await showCode({
    title: `${ss.length} Sample${ss.length > 1 ? 's' : ''} teilen · ${fmtSec1(sec)}`,
    code,
    steps: [
      'Dein Freund öffnet <b>Mobile Sample Manager</b> → Menü → <b>Samples empfangen</b> und scannt diesen Code.',
      'Sein Handy zeigt dann einen <b>Antwort-Code</b> – den scannst du.',
      'Am besten seid ihr im selben WLAN.',
    ],
    buttons: [{ label: 'Als Datei', value: 'file', cls: 'ghost' }, { label: 'Antwort scannen', value: 'scan', cls: 'primary' }],
  });
  if (go === 'file') { pc.close(); return shareFile(ss); }
  if (go !== 'scan') { pc.close(); return; }

  const ans = await scanCode({ title: 'Antwort-Code scannen', hint: 'Scanne den Code, der jetzt auf dem Handy deines Freundes angezeigt wird.', expect: 'A' });
  if (!ans) { pc.close(); return; }
  try {
    const { sdp } = await decodeCode(ans);
    await pc.setRemoteDescription({ type: 'answer', sdp });
  } catch (e) { pc.close(); return alertDialog('Code ungültig', esc(e.message || String(e))); }

  await modal({
    title: 'Senden',
    html: `<div class="share-status big" id="sendStatus">${progressHtml('Verbinde …', 0)}</div>`,
    buttons: [{ label: 'Schließen', value: null, cls: 'ghost' }],
    onOpen: (b, close) => {
      const st = (h) => { const el = $('#sendStatus', b); if (el) el.innerHTML = h; };
      const fail = (msg) => {
        st(`<p class="warn">${esc(msg)}</p><p class="muted small">Tipp: Beide Handys ins selbe WLAN – oder die Samples <a href="#" id="asFile">als Datei teilen</a>.</p>`);
        const a = $('#asFile', b);
        if (a) a.onclick = (e) => { e.preventDefault(); close(null); setTimeout(() => shareFile(ss), 300); };
      };
      const timer = setTimeout(() => { if (dc.readyState !== 'open') { fail('Keine Verbindung zustande gekommen.'); pc.close(); } }, 25000);
      const run = async () => {
        clearTimeout(timer);
        try {
          await sendBytes(dc, bytes, (p) => st(progressHtml(`Sende … ${Math.round(p * 100)} %`, p)));
          st(progressHtml('Warte auf Bestätigung …', 1));
          const ok = await new Promise((r) => { const t = setTimeout(() => r(false), 30000); dc.onmessage = (e) => { if (typeof e.data === 'string' && JSON.parse(e.data).t === 'ok') { clearTimeout(t); r(true); } }; });
          st(ok ? `<div class="done-big">${ic('check')}<span>Gesendet</span></div>` : '<p>Gesendet – keine Bestätigung erhalten.</p>');
          if (ok) setTimeout(() => { pc.close(); close(true); }, 1400);
        } catch (e) { fail(e.message || String(e)); }
      };
      if (dc.readyState === 'open') run(); else dc.onopen = run;
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') { clearTimeout(timer); fail('Verbindung fehlgeschlagen.'); } };
    },
  });
  if (pc.connectionState !== 'closed') setTimeout(() => pc.close(), 2000);
}

// ---------------------------------------------------------------- Empfangen
export async function receive() {
  const how = await modal({
    title: 'Samples empfangen',
    html: `<p class="muted small">Dein Freund wählt Samples aus und tippt auf <b>Mehr → Teilen</b>.</p>
      <div class="tiles two">
        <button class="tile" data-v="scan">${ic('qr')}<span>QR-Code scannen</span></button>
        <button class="tile" data-v="file">${ic('doc-plus')}<span>Kit-Datei öffnen</span></button>
      </div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }],
    onOpen: (b, close) => b.querySelectorAll('.tile').forEach((t) => { t.onclick = () => close(t.dataset.v); }),
  });
  if (how === 'file') return receiveFile();
  if (how === 'scan') return receiveQR();
}

function receiveFile() {
  const inp = $('#fileKit');
  inp.onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const ss = await busy('Lese Kit …', async () => parseKit(await f.arrayBuffer()));
      importDialog(ss, f.name);
    } catch (err) { alertDialog('Kit konnte nicht gelesen werden', esc(err.message || String(err))); }
  };
  inp.click();
}

async function receiveQR() {
  if (!hasRtc()) return alertDialog('Nicht verfügbar', 'Dieser Browser unterstützt keine Direktverbindung. Lass dir die Samples als Kit-Datei schicken.');
  const offer = await scanCode({ title: 'Code scannen', hint: 'Scanne den QR-Code auf dem Handy deines Freundes.', expect: 'O' });
  if (!offer) return;
  const pc = new RTCPeerConnection({ iceServers: ICE });
  let dcResolve;
  const dcP = new Promise((r) => { dcResolve = r; });
  pc.ondatachannel = (e) => dcResolve(e.channel);
  let code;
  try {
    await busy('Erzeuge Antwort …', async () => {
      const { sdp } = await decodeCode(offer);
      await pc.setRemoteDescription({ type: 'offer', sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await waitIce(pc);
      code = await encodeCode('A', pc.localDescription.sdp);
    });
  } catch (e) { pc.close(); return alertDialog('Code ungültig', esc(e.message || String(e))); }

  let received = null;
  await showCode({
    title: 'Antwort-Code',
    code,
    steps: ['Jetzt scannt dein Freund diesen Code.', 'Die Samples kommen dann automatisch an.'],
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }],
    onOpen: (b, close) => {
      const st = (h) => { const el = $('#shStatus', b); if (el) el.innerHTML = h; };
      st('<p class="muted small center">Warte auf Verbindung …</p>');
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') st('<p class="warn center">Verbindung fehlgeschlagen. Seid ihr im selben WLAN? Sonst als Kit-Datei schicken lassen.</p>'); };
      dcP.then((dc) => receiveBytes(dc, (p) => {
        b.querySelector('.qr-card')?.classList.add('faded');
        st(progressHtml(`Empfange … ${Math.round(p * 100)} %`, p));
      })).then((u8) => { received = u8; setTimeout(() => close(true), 250); })
        .catch((e) => st(`<p class="warn center">${esc(e.message || String(e))}</p>`));
    },
  });
  setTimeout(() => pc.close(), 1500);
  if (!received) return;
  let ss;
  try { ss = parseKit(received); } catch (e) { return alertDialog('Fehler', esc(e.message || String(e))); }
  importDialog(ss, 'QR');
}

/** Empfangene Samples ansehen, auswählen und einfügen */
export async function importDialog(ss, from) {
  const free = lib.loaded ? P.freeBytes(lib.samples) : E.MAX_DATA_SIZE;
  const res = await modal({
    title: `${ss.length} Sample${ss.length > 1 ? 's' : ''} empfangen`,
    html: `<div class="dup-list recv-list">${ss.map((s, i) => `<label class="dup keep"><input type="checkbox" data-i="${i}" checked>
        <span class="slot-chip">${s.osc}</span><span class="dup-name">${esc(s.name)}</span><span class="dup-tag">${fmtSec(E.sampleDuration(s))}</span></label>`).join('')}</div>
      <div class="form-row"><label for="rcAt">Einfügen ab Slot <span class="muted">(leer = nächste freie)</span></label>
        <input type="number" id="rcAt" class="slot-input" min="19" max="999" inputmode="numeric" placeholder="automatisch"></div>
      ${switchRow('rcKeep', 'Original-Slots verwenden, wenn frei', false)}
      <p class="muted small" id="rcInfo"></p>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, {
      label: 'Einfügen', cls: 'primary',
      value: (b) => ({ idx: [...b.querySelectorAll('input[type=checkbox][data-i]')].filter((x) => x.checked).map((x) => +x.dataset.i), at: $('#rcAt', b).value, keep: $('#rcKeep', b).checked }),
    }],
    onOpen: (b) => {
      const upd = () => {
        const sel = ss.filter((s, i) => b.querySelector(`input[data-i="${i}"]`).checked);
        const need = sel.reduce((a, s) => a + E.sampleBytes(s), 0);
        b.querySelectorAll('.dup').forEach((l) => l.classList.toggle('keep', l.querySelector('input').checked));
        $('#rcInfo', b).innerHTML = `${sel.length} ausgewählt · ${fmtSec1(E.bytesToSec(need))} · frei: ${fmtSec1(E.bytesToSec(free))}${need > free ? ' · <span class="warn-t">passt nicht</span>' : ''}`;
      };
      $('.recv-list', b).addEventListener('change', upd);
      upd();
    },
  });
  if (!res || !res.idx.length) return;
  const list = res.idx.map((i) => ss[i]);
  const at = res.at ? Math.max(19, Math.min(999, +res.at)) : null;
  const out = await insertSamples(list, { at, exact: res.keep, label: `${list.length} empfangen (${from})` });
  if (out) toast(`${list.length} Sample${list.length > 1 ? 's' : ''} eingefügt`);
}
