// state.js — Bibliotheks-Zustand, Undo/Redo, Autosave
import { dbSet, dbGet, dbDel } from './store.js';

export const lib = {
  loaded: false,
  fileName: '',
  samples: [],
  fmtTpl: null,
  dirty: false,
};

const undoStack = [];
const redoStack = [];
const listeners = new Set();
export function onChange(fn) { listeners.add(fn); }
function emit() { for (const fn of listeners) fn(); scheduleAutosave(); }

const sortOsc = (arr) => [...arr].sort((a, b) => a.osc - b.osc);

export function loadLibrary({ samples, fileName, fmtTpl }) {
  lib.loaded = true;
  lib.fileName = fileName;
  lib.samples = sortOsc(samples);
  lib.fmtTpl = fmtTpl || null;
  lib.dirty = false;
  undoStack.length = 0;
  redoStack.length = 0;
  emit();
}

/** Neuen Zustand übernehmen (mit Undo-Eintrag). Sample-Objekte werden nie verändert, nur ersetzt. */
export function commit(samples, label = '') {
  undoStack.push({ samples: lib.samples, label });
  if (undoStack.length > 50) undoStack.shift();
  redoStack.length = 0;
  lib.samples = sortOsc(samples);
  lib.dirty = true;
  emit();
}

export function undo() {
  const prev = undoStack.pop();
  if (!prev) return null;
  redoStack.push({ samples: lib.samples, label: prev.label });
  lib.samples = prev.samples;
  lib.dirty = true;
  emit();
  return prev.label;
}
export function redo() {
  const next = redoStack.pop();
  if (!next) return null;
  undoStack.push({ samples: lib.samples, label: next.label });
  lib.samples = next.samples;
  lib.dirty = true;
  emit();
  return next.label;
}
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;

// ---------------------------------------------------------------- Autosave
let saveTimer = null;
function scheduleAutosave() {
  if (!lib.loaded) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveSession, 1500);
}
async function saveSession() {
  try {
    await dbSet('session', {
      savedAt: Date.now(),
      fileName: lib.fileName,
      fmtTpl: lib.fmtTpl,
      samples: lib.samples.map((s) => ({ ...s })),
    });
  } catch (e) { console.warn('Autosave fehlgeschlagen', e); }
}
export async function getSavedSession() {
  try { return await dbGet('session'); } catch (e) { return null; }
}
export async function clearSavedSession() { try { await dbDel('session'); } catch (e) { /* ignore */ } }
