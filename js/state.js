// state.js — Bibliotheks-Zustand, Undo/Redo, Speichern & Wiederherstellen
import { dbSet, dbGet, dbDel } from './store.js';
import { parsePatternFile, buildPatternFile } from './pattern.js';

export const lib = {
  loaded: false,
  fileName: '',
  samples: [],
  fmtTpl: null,
  dirty: false,
  savedAt: 0,
  /** Pattern-Datei: { name, kind, count, bytes, refs, names, offset, check } oder null */
  pat: null,
  /** OSC (wie in der Pattern-Datei) → uid des Samples, dem der Verweis folgt */
  patLinks: {},
  /** Parts, deren Pitch die App beim Speichern umschreibt: { Verweis-Position: Pitch } */
  patPitch: {},
};

/** Pattern-Datei im aktuellen Stand: Slots und Pitch passend zu den Samples → { bytes, changed, missing, pitched } */
export const patternOut = () => buildPatternFile(lib.pat, lib.pat.offset, lib.patLinks, lib.samples, lib.patPitch);

const undoStack = [];
const redoStack = [];
const listeners = new Set();
export function onChange(fn) { listeners.add(fn); }
function emit() { for (const fn of listeners) fn(); scheduleAutosave(); }

const sortOsc = (arr) => [...arr].sort((a, b) => a.osc - b.osc);

export function loadLibrary({ samples, fileName, fmtTpl, dirty = false, pat = null, patLinks = {}, patPitch = {}, savedAt = 0 }) {
  lib.loaded = true;
  lib.fileName = fileName;
  lib.samples = sortOsc(samples);
  lib.fmtTpl = fmtTpl || null;
  lib.dirty = dirty;
  lib.pat = pat;
  lib.patLinks = patLinks;
  lib.patPitch = patPitch;
  lib.savedAt = savedAt;
  undoStack.length = 0;
  redoStack.length = 0;
  emit();
}

/** Neuen Zustand übernehmen (mit Undo-Eintrag). Sample-Objekte werden nie verändert, nur ersetzt. */
export function commit(samples, label = '', { patLinks, patPitch } = {}) {
  undoStack.push({ samples: lib.samples, patLinks: lib.patLinks, patPitch: lib.patPitch, label });
  if (undoStack.length > 50) undoStack.shift();
  redoStack.length = 0;
  lib.samples = sortOsc(samples);
  if (patLinks) lib.patLinks = patLinks;
  if (patPitch) lib.patPitch = patPitch;
  lib.dirty = true;
  emit();
}

/** Pattern-Datei setzen/entfernen (nicht rückgängig machbar, wird aber gespeichert) */
export function setPattern(pat, links) {
  lib.pat = pat;
  lib.patLinks = links || {};
  lib.patPitch = {};
  for (const e of [...undoStack, ...redoStack]) { e.patLinks = lib.patLinks; e.patPitch = lib.patPitch; }
  lib.dirty = true;
  emit();
}

export function undo() {
  const prev = undoStack.pop();
  if (!prev) return null;
  redoStack.push({ samples: lib.samples, patLinks: lib.patLinks, patPitch: lib.patPitch, label: prev.label });
  lib.samples = prev.samples;
  lib.patLinks = prev.patLinks;
  lib.patPitch = prev.patPitch;
  lib.dirty = true;
  emit();
  return prev.label;
}
export function redo() {
  const next = redoStack.pop();
  if (!next) return null;
  undoStack.push({ samples: lib.samples, patLinks: lib.patLinks, patPitch: lib.patPitch, label: next.label });
  lib.samples = next.samples;
  lib.patLinks = next.patLinks;
  lib.patPitch = next.patPitch;
  lib.dirty = true;
  emit();
  return next.label;
}
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;

// ---------------------------------------------------------------- Speichern (IndexedDB)
// 'session' = aktueller Arbeitsstand (automatisch), 'saved' = zuletzt gespeicherter Stand.
function snapshot() {
  return {
    savedAt: Date.now(),
    fileName: lib.fileName,
    fmtTpl: lib.fmtTpl,
    dirty: lib.dirty,
    samples: lib.samples.map((s) => ({ ...s })),
    pat: lib.pat ? { name: lib.pat.name, bytes: lib.pat.bytes, offset: lib.pat.offset, check: lib.pat.check } : null,
    patLinks: lib.patLinks,
    patPitch: lib.patPitch,
  };
}
let saveTimer = null;
function scheduleAutosave() {
  if (!lib.loaded) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveSession, 1200);
}
async function saveSession() {
  try { await dbSet('session', snapshot()); } catch (e) { console.warn('Autosave fehlgeschlagen', e); }
}

/** Aktuellen Stand als „gespeichert“ ablegen (überschreibt den letzten gespeicherten Stand) */
export async function saveNow() {
  lib.dirty = false;
  lib.savedAt = Date.now();
  const snap = snapshot();
  clearTimeout(saveTimer);
  await dbSet('saved', snap);
  await dbSet('session', snap);
  for (const fn of listeners) fn();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

function restorePat(p) {
  if (!p || !p.bytes) return null;
  try {
    const pat = parsePatternFile(p.bytes, p.name);
    pat.offset = p.offset ?? 1;
    pat.check = p.check || null;
    return pat;
  } catch (e) { return null; }
}
function loadSnap(s) {
  loadLibrary({ samples: s.samples, fileName: s.fileName, fmtTpl: s.fmtTpl, dirty: !!s.dirty, pat: restorePat(s.pat), patLinks: s.patLinks || {}, patPitch: s.patPitch || {}, savedAt: s.savedAt });
}

/** Beim Start: zuletzt bearbeiteten Stand laden. Gibt 'session' | 'saved' | null zurück. */
export async function restoreLast() {
  let s = null;
  try { s = await dbGet('session'); } catch (e) { /* ignore */ }
  if (s && s.samples) { loadSnap(s); return s.dirty ? 'session' : 'saved'; }
  try { s = await dbGet('saved'); } catch (e) { /* ignore */ }
  if (s && s.samples) { loadSnap(s); return 'saved'; }
  return null;
}
/** Ungespeicherte Änderungen verwerfen → letzter gespeicherter Stand */
export async function revertToSaved() {
  const s = await dbGet('saved');
  if (!s || !s.samples) return false;
  loadSnap({ ...s, dirty: false });
  return true;
}
export async function hasSaved() { try { return !!(await dbGet('saved')); } catch (e) { return false; } }
export async function clearSavedSession() { try { await dbDel('session'); await dbDel('saved'); } catch (e) { /* ignore */ } }
export async function getSavedSession() { try { return await dbGet('session'); } catch (e) { return null; } }

// Datei-Handles (File System Access API, z. B. Chrome am Computer) → echtes Überschreiben
export async function setHandle(kind, handle) { try { const h = (await dbGet('handles')) || {}; h[kind] = handle || null; await dbSet('handles', h); } catch (e) { /* ignore */ } }
export async function getHandle(kind) { try { const h = await dbGet('handles'); return h ? h[kind] : null; } catch (e) { return null; } }
