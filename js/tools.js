// tools.js — Bibliotheks-Menü: Speichern, Patterns mitziehen, Duplikate, Stille kürzen (alle)
import * as E from './e2s.js';
import * as O from './ops.js';
import * as PT from './pattern.js';
import * as P from './pitch.js';
import { trailingSilenceCut } from './dsp.js';
import { lib, commit, setPattern, patternOut, saveNow, revertToSaved, hasSaved, getHandle, setHandle } from './state.js';
import { render, trimAll, patFileName, selectUids } from './library.js';
import { $, $$, esc, fmtSec, toast, busy, modal, confirmDialog, alertDialog, ic } from './ui.js';
import { saveFile } from './store.js';
import { playSample, stopSample, isPlaying } from './audio.js';

const fmtSec1 = (s) => s.toFixed(1).replace('.', ',') + ' s';

// ---------------------------------------------------------------- Speichern
async function writeHandle(h, bytes) {
  try {
    if (h.queryPermission && (await h.queryPermission({ mode: 'readwrite' })) !== 'granted'
      && (await h.requestPermission({ mode: 'readwrite' })) !== 'granted') return false;
    const w = await h.createWritable();
    await w.write(bytes);
    await w.close();
    return true;
  } catch (e) { return false; }
}

/** Aktuellen Stand speichern: in der App (wird beim nächsten Start automatisch geladen) und – wo möglich – in die Originaldatei */
export async function saveAll() {
  if (!lib.loaded) return;
  const disk = [];
  await busy('Speichere …', async () => {
    await saveNow();
    const h = await getHandle('all');
    if (h && (await writeHandle(h, E.buildAll(lib.samples, lib.fmtTpl)))) disk.push('.all');
    const hp = lib.pat && (await getHandle('pat'));
    if (hp && (await writeHandle(hp, patternOut().bytes))) disk.push('Patterns');
  });
  render();
  toast(disk.length ? `Gespeichert · ${disk.join(' + ')} überschrieben` : 'Gespeichert – öffnet sich beim nächsten Start automatisch', 3200);
}

export async function revert() {
  if (!(await hasSaved())) return alertDialog('Kein gespeicherter Stand', 'Es wurde noch nichts gespeichert. Tippe auf „Speichern“, um den aktuellen Stand festzuhalten.');
  if (!(await confirmDialog('Änderungen verwerfen?', 'Alle Änderungen seit dem letzten Speichern gehen verloren (auch die Rückgängig-Liste).', 'Verwerfen', true))) return;
  await revertToSaved();
  render();
  toast('Gespeicherter Stand geladen');
}

// ---------------------------------------------------------------- Patterns
async function pickPatternFile() {
  if (window.showOpenFilePicker && !matchMedia('(pointer: coarse)').matches) {
    try {
      const [h] = await window.showOpenFilePicker();
      return { file: await h.getFile(), handle: h };
    } catch (e) { if (e && e.name === 'AbortError') return null; }
  }
  return new Promise((resolve) => {
    const inp = $('#filePat');
    inp.onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; resolve(f ? { file: f, handle: null } : null); };
    inp.click();
  });
}

async function loadPattern() {
  const pick = await pickPatternFile();
  if (!pick) return false;
  try {
    const pat = PT.parsePatternFile(await pick.file.arrayBuffer(), pick.file.name);
    const d = PT.detectOffset(pat, lib.samples);
    pat.offset = d.offset;
    pat.check = d;
    setPattern(pat, PT.linkRefs(pat, d.offset, lib.samples));
    setHandle('pat', pick.handle);
    toast(`${pat.count} Pattern${pat.count > 1 ? 's' : ''} geladen – Verweise werden ab jetzt mitgezogen`, 3600);
    return true;
  } catch (err) {
    alertDialog('Pattern-Datei nicht lesbar', esc(err.message || String(err)));
    return false;
  }
}

export async function patternSheet() {
  if (!lib.loaded) return alertDialog('Erst eine .all öffnen', 'Öffne zuerst deine e2sSample.all – dann kannst du die passende Pattern-Datei dazuladen.');
  if (!lib.pat) {
    const go = await modal({
      title: 'Patterns mitziehen',
      html: `<p>Wenn du Samples verschiebst, zeigen deine Patterns sonst auf die falschen Slots. Lade die Pattern-Sicherung deiner Electribe dazu, dann passt die App die Verweise <b>automatisch</b> an – auch beim Löschen von Duplikaten.</p>
        <ol class="small muted steps">
          <li>Am Electribe im Data-Utility-Menü die Patterns auf die SD-Karte exportieren (Datei <b>.e2sallpat</b>).</li>
          <li>Hier laden – sie wird zusammen mit der .all gespeichert.</li>
          <li>Beim Exportieren die angepasste Pattern-Datei mit exportieren und am Electribe wieder importieren.</li>
        </ol>`,
      buttons: [{ label: 'Abbrechen', value: false, cls: 'ghost' }, { label: 'Pattern-Datei wählen', value: true, cls: 'primary' }],
    });
    if (!go || !(await loadPattern())) return;
  }
  const pat = lib.pat;
  const st = PT.patternStats(pat, pat.offset, lib.patLinks, lib.samples);
  const unused = lib.samples.filter((s) => !st.uses.has(s.uid));
  // Samples mit −48, deren Parts noch auf Pitch 0 stehen (z. B. Sample gepitcht, bevor die Pattern-Datei geladen war)
  const todo = PT.partsByPitch(pat, pat.offset, lib.patLinks, lib.samples, new Set(lib.samples.filter(P.pitchSemisOf).map((s) => s.uid)), lib.patPitch);
  const pitched = patternOut().pitched;
  const chk = pat.check || { hits: 0, misses: 0 };
  const chkTxt = chk.hits + chk.misses === 0
    ? 'Keine Verweise auf Slots 501–999 – Zuordnung nicht prüfbar.'
    : `${chk.hits} von ${chk.hits + chk.misses} Verweisen auf Slots 501–999 zeigen auf vorhandene Samples.`;
  const warn = chk.misses > chk.hits ? '<div class="warn">Viele Verweise zeigen auf leere Slots. Passt die Pattern-Datei zu dieser .all (gleiches Gerät, gleicher Stand)?</div>' : '';
  const res = await modal({
    title: 'Patterns mitziehen',
    html: `${warn}
      <div class="info-grid">
        <span>Datei</span><span>${esc(pat.name || 'Patterns')}</span>
        <span>Patterns</span><span>${pat.count} · ${st.total} Part-Verweise</span>
        <span>Verknüpft</span><span>${st.linked} Verweise folgen ihren Samples</span>
        <span>Angepasst</span><span><b>${st.changed}</b> Verweise zeigen auf neue Slots</span>
        ${pitched ? `<span>Pitch</span><span><b>${pitched}</b> ${pitched === 1 ? 'Part geht' : 'Parts gehen'} auf −48</span>` : ''}
        ${st.missing ? `<span>Verwaist</span><span style="color:var(--orange)">${st.missing} Verweise auf gelöschte Samples</span>` : ''}
        <span>Prüfung</span><span>${chkTxt}</span>
      </div>
      <div class="cellgroup">
        <button class="cell action" data-v="unused">${ic('select')}<span>Ungenutzte Samples auswählen</span><span class="count">${unused.length}</span></button>
        ${todo.zero.length ? `<button class="cell action" data-v="pitch">${ic('sparkle')}<span>Pitch −48 nachtragen</span><span class="count">${todo.zero.length}</span></button>` : ''}
        <button class="cell action" data-v="export">${ic('download')}<span>Pattern-Datei exportieren</span></button>
        <button class="cell action" data-v="reload">${ic('folder')}<span>Andere Pattern-Datei laden</span></button>
        <button class="cell action danger" data-v="remove">${ic('trash')}<span>Pattern-Datei entfernen</span></button>
      </div>
      <p class="muted small">„Ungenutzt“ = kein Part in irgendeinem Pattern verwendet das Sample. Ideal, um Speicher freizumachen.${todo.zero.length ? ' „Nachtragen“ = Parts, die ein −48-Sample noch mit Pitch 0 spielen, auf −48 stellen.' : ''}</p>`,
    buttons: [{ label: 'Fertig', value: null, cls: 'primary' }],
    onOpen: (b, close) => { $$('[data-v]', b).forEach((x) => { x.onclick = () => close(x.dataset.v); }); },
  });
  if (res === 'unused') {
    if (!unused.length) return toast('Alle Samples werden in Patterns verwendet');
    selectUids(unused.map((s) => s.uid));
    toast(`${unused.length} ungenutzte Samples ausgewählt`);
  } else if (res === 'pitch') {
    commit(lib.samples, 'Pitch −48 in Patterns', { patPitch: PT.withPitch(lib.patPitch, todo.zero, P.E2_PITCH) });
    render();
    toast(`${todo.zero.length}× Pitch −48 in den Patterns gesetzt`, 3000);
  } else if (res === 'export') {
    await saveFile(patternOut().bytes, patFileName(), 'application/octet-stream');
  } else if (res === 'reload') {
    if (await loadPattern()) patternSheet();
  } else if (res === 'remove') {
    if (await confirmDialog('Pattern-Datei entfernen?', 'Verweise werden dann nicht mehr mitgezogen.', 'Entfernen', true)) { setPattern(null, {}); setHandle('pat', null); render(); }
  }
}

// ---------------------------------------------------------------- Duplikate
export async function duplicates() {
  if (!lib.loaded || lib.samples.length < 2) return toast('Keine Duplikate gefunden');
  let ignoreTail = true;
  let groups = [];
  const endOf = (s) => trailingSilenceCut(s.pcm, s.channels, s.rate, { thresholdDb: -70 }).newFrames;
  const compute = () => { groups = O.findDuplicates(lib.samples, ignoreTail ? endOf : null); };
  await busy('Suche Duplikate …', async () => compute());
  const keep = new Map(); // Gruppenindex → uid
  const html = () => groups.length
    ? groups.map((g, gi) => {
      const k = keep.get(gi) || g[0].uid;
      return `<div class="dup-group">${g.map((s) => `<label class="dup${s.uid === k ? ' keep' : ''}"><input type="radio" name="dg${gi}" value="${s.uid}"${s.uid === k ? ' checked' : ''}>
          <span class="slot-chip">${s.osc}</span><span class="dup-name">${esc(s.name)}</span><span class="dim">${fmtSec(E.sampleDuration(s))}</span>
          <button class="mini dup-play" data-uid="${s.uid}" aria-label="Anhören">${ic('play')}</button>
          <span class="dup-tag">${s.uid === k ? 'behalten' : 'löschen'}</span></label>`).join('')}</div>`;
    }).join('')
    : '<p class="muted">Keine doppelten Samples gefunden. 🎉</p>';
  const summary = () => {
    const del = groups.reduce((a, g) => a + g.length - 1, 0);
    const bytes = groups.reduce((a, g, gi) => a + g.filter((s) => s.uid !== (keep.get(gi) || g[0].uid)).reduce((x, s) => x + E.sampleBytes(s), 0), 0);
    return del ? `${del} Duplikat${del > 1 ? 'e' : ''} in ${groups.length} Gruppe${groups.length > 1 ? 'n' : ''} · spart ${fmtSec1(E.bytesToSec(bytes))}` : '';
  };
  const res = await modal({
    title: 'Duplikate',
    html: `<p class="small">Gleiche Audiodaten in mehreren Slots. Tippe an, welches Sample <b>behalten</b> wird.${lib.pat ? ' Pattern-Verweise auf gelöschte Duplikate zeigen danach auf das behaltene Sample.' : ''}</p>
      <div class="form-row"><label class="toggle"><span>Stille am Ende ignorieren</span><input type="checkbox" class="switch" id="dupTail" checked></label></div>
      <div id="dupList" class="dup-list"></div>
      <div class="muted small" id="dupSum"></div>`,
    buttons: [{ label: 'Abbrechen', value: null, cls: 'ghost' }, { label: 'Duplikate löschen', cls: 'danger primary', value: () => true }],
    onOpen: (b) => {
      const upd = () => {
        $('#dupList', b).innerHTML = html();
        $('#dupSum', b).textContent = summary();
        $$('#dupList input[type=radio]', b).forEach((r) => { r.onchange = () => { const gi = +r.name.slice(2); keep.set(gi, r.value); upd(); }; });
        $$('.dup-play', b).forEach((x) => {
          x.onclick = (e) => {
            e.preventDefault(); e.stopPropagation();
            const s = lib.samples.find((y) => y.uid === x.dataset.uid);
            if (isPlaying(s.uid)) stopSample(); else playSample(s);
          };
        });
      };
      $('#dupTail', b).onchange = async () => { ignoreTail = $('#dupTail', b).checked; keep.clear(); compute(); upd(); };
      upd();
    },
  });
  stopSample();
  if (!res || !groups.length) return;
  let links = lib.patLinks;
  const del = new Set();
  groups.forEach((g, gi) => {
    const k = keep.get(gi) || g[0].uid;
    const drop = g.filter((s) => s.uid !== k).map((s) => s.uid);
    drop.forEach((u) => del.add(u));
    if (lib.pat) links = PT.relink(links, drop, k);
  });
  commit(lib.samples.filter((s) => !del.has(s.uid)), `${del.size} Duplikate gelöscht`, { patLinks: links });
  render();
  toast(`${del.size} Duplikat${del.size > 1 ? 'e' : ''} gelöscht`);
}

// ---------------------------------------------------------------- Alle Patterns leeren
// assets/ClearALL.e2sallpat.gz: 250 Init-Patterns (gzip, 24 KB statt 4 MB), wird bitgenau entpackt
async function clearPatterns() {
  const go = await modal({
    title: 'Alle Patterns leeren',
    html: `<p>Eine Pattern-Datei mit <b>250 leeren Patterns</b>. Importierst du sie am Electribe, sind alle Patterns auf einmal zurückgesetzt – statt jedes einzeln mit „Initialize Pattern“.</p>
      <div class="warn">Das überschreibt <b>alle</b> Patterns auf dem Gerät. Vorher deine Patterns auf die SD-Karte exportieren, falls du sie behalten willst.</div>
      <ol class="small muted steps">
        <li><b>ClearALL.e2sallpat</b> herunterladen und auf die SD-Karte kopieren.</li>
        <li>Am Electribe die Patterns von der SD-Karte importieren.</li>
      </ol>`,
    buttons: [{ label: 'Abbrechen', value: false, cls: 'ghost' }, { label: 'Herunterladen', value: true, cls: 'primary' }],
  });
  if (!go) return;
  try {
    const r = await fetch('assets/ClearALL.e2sallpat.gz');
    if (!r.ok) throw new Error('Datei nicht gefunden (' + r.status + ')');
    const bytes = new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    await saveFile(bytes, 'ClearALL.e2sallpat');
  } catch (e) {
    alertDialog('Download fehlgeschlagen', esc(e.message || String(e)));
  }
}

// ---------------------------------------------------------------- Menü
export const MENU_ACTIONS = {
  save: saveAll,
  revert,
  patterns: patternSheet,
  trimall: () => trimAll(),
  dups: duplicates,
  peek: async () => (await import('./peek.js')).openPeek(),
  receive: async () => (await import('./share.js')).receive(),
  clearpat: clearPatterns,
};
