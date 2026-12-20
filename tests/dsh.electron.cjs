// Run against the production renderer and preload, with isolated IPC and storage.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
app.setPath('userData', path.join(app.getPath('temp'), 'mermind-ui-' + randomUUID()));
app.disableHardwareAcceleration();
const page = path.resolve(__dirname, '../dist/renderer/index.html');
const source = 'mindmap\n  Plan\n    Alt\n      Blatt\n    Zwei';
const response = process.env.MERMIND_TEST_REPLY || '```mermaid\nmindmap\n  root((Plan))\n    Prüfung\n    Ergebnis\n```';
const sends = [], actions = [];
const first = { sessionId: 'session-a', title: 'Forschung', pageLive: true };
const second = { sessionId: 'session-b', title: 'Büro', pageLive: true };
let live = first, version = 2, phase = 'write-failed', failOnce = false;
ipcMain.on('mermind:get-version', event => { event.returnValue = '0.2.0'; });
ipcMain.handle('mermind:update-get-state', () => ({ status: 'idle' }));
ipcMain.handle('mermind:recent-get', () => []);
ipcMain.handle('mermind:dsh-status', () => ({ ok: true, version, canPrompt: true, canCreate: true, target: live }));
ipcMain.handle('mermind:dsh-send', (_, req) => {
  sends.push(req);
  if (failOnce) { failOnce = false; return { ok: false, code: 'timeout', message: 'DO NOT DISPLAY 此处禁止显示' }; }
  return { ok: true, sessionId: req.sessionId ?? req.expectedSessionId, title: 'Forschung', requestId: `mermind-${req.clientRequestId}` };
});
ipcMain.handle('mermind:dsh-command', (_, req) => {
  actions.push(req);
  if (req.action === 'create') return { ok: true, sessionId: 'session-c', title: 'Neue Arbeit' };
  if (req.action === 'open') return { ok: true, sessionId: req.sessionId };
  if (req.requestId && sends[1]?.clientRequestId && !sends[2] && req.requestId === `mermind-${sends[1].clientRequestId}`) return { ok: false, code: 'unknown-request' };
  if (req.retryWrite) phase = 'written';
  return { ok: true, sessionId: req.sessionId, phase, reply: response, outputFile: 'Plan.md', outputDir: 'Test' };
});
ipcMain.handle('mermind:dsh-open-output', (_, req) => { actions.push(req); return true; });
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1280, height: 860, useContentSize: true,
    webPreferences: { preload: path.resolve(__dirname, '../dist/preload/index.cjs'), partition: 'dsh-ui-test', offscreen: true, backgroundThrottling: false } });
  const run = js => win.webContents.executeJavaScript(js);
  const wait = async (expr, timeout = 6000) => {
    const end = Date.now() + timeout;
    while (!await run(`Boolean(${expr})`)) {
      if (Date.now() > end) throw Error(`Timeout: ${expr}\n${await run('document.body.innerText.slice(-900)')}`);
      await delay(60);
    }
  };
  const click = async selector => { const el = `document.querySelector(${JSON.stringify(selector)})`; await wait(el); await run(`${el}.click()`); await delay(45); };
  const button = async text => {
    const el = `Array.from(document.querySelectorAll('dialog[open] button')).find(b => !b.disabled && b.textContent.trim().startsWith(${JSON.stringify(text)}))`;
    await wait(el); await run(`${el}.click()`); await delay(60);
  };
  const has = text => `document.querySelector('dialog[open]')?.innerText.includes(${JSON.stringify(text)})`;
  const open = () => click('[aria-label="Sitzung und Sendeoptionen"]');
  const history = () => click('[aria-label^="Sendeverlauf öffnen"]');
  const close = () => click('dialog [aria-label="Schließen"]');
  const snapshot = async name => {
    if (!process.env.MERMIND_UI_SCREENSHOTS) return;
    await delay(100);
    fs.writeFileSync(path.join(process.env.MERMIND_UI_SCREENSHOTS, name + '.png'), (await win.webContents.capturePage()).toPNG());
  };
  const draft = `JSON.parse(localStorage.getItem('mermind:drafts:v1'))[0].code`;
  const reload = async (lang, id, data = source) => {
    const tabs = [{ id, title: 'Entwurf', filePath: 'Entwurf.mmd', code: data, savedCode: data },
      { id: 'two', title: 'Zweites Dokument', filePath: 'Zwei.mmd', code: source, savedCode: source }];
    await run(`localStorage.setItem('mermind:drafts:v1', ${JSON.stringify(JSON.stringify(tabs))}); localStorage.setItem('mermind:prefs:v1', ${JSON.stringify(JSON.stringify({ lang, darkMode: lang === 'en' }))})`);
    await win.loadFile(page); await wait('document.querySelector(\'[aria-label="Sitzung und Sendeoptionen"]\')');
  };
  await win.loadFile(page);
  await reload('zh', 'first');
  await history(); await wait(has('Noch keine Sendungen')); await close();
  await open(); await button('Aktuelle Sitzung anheften'); await wait(has('Angeheftet'));
  live = second; await button('Verbindung prüfen'); await wait(has('In DSH geöffnet · Büro'));
  await snapshot('send');
  await click('dialog .dsh-primary');
  assert.equal(sends[0].sessionId, first.sessionId);
  assert.equal(sends[0].text, source);
  await wait(has('In der Warteschlange'));
  await run("window.dispatchEvent(new Event('focus'))");
  await wait(has('Speichern fehlgeschlagen'));
  await button('Nur Speichern wiederholen'); await wait(has('Gespeichert'));
  assert.equal(sends.length, 1);
  await button('Datei öffnen'); await button('Sitzung öffnen');
  assert(actions.some(a => a.outputFile === 'Plan.md'));
  assert(actions.some(a => a.action === 'open' && a.sessionId === first.sessionId));
  await button('In Mindmap übernehmen'); await wait(has('Prüfung'));
  await click('.dsh-preview .dsh-row:nth-last-of-type(1) input');
  assert(await run("document.querySelector('dialog').lang === 'de' && !/[\\u4e00-\\u9fff]/u.test(document.querySelector('dialog').innerText)"));
  await snapshot('history');
  await button('Auswahl übernehmen'); await wait('!document.querySelector("dialog[open]")');
  assert.match(await run(draft), /Prüfung/); assert.doesNotMatch(await run(draft), /Ergebnis/);
  await run("document.body.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'z',ctrlKey:true}))");
  assert.equal(await run(draft), source);
  await run("document.body.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'y',ctrlKey:true}))");
  assert.match(await run(draft), /Prüfung/);
  await reload('en', 'reopened', source + '\n    Manuell');
  await open(); await wait(has('Angeheftet')); await wait(has('Forschung'));
  await button('Sendeverlauf'); await button('Erneut prüfen'); await wait(has('Aktuelles Ziel bestätigen'));
  assert(await run("document.querySelector('.dsh-preview .dsh-primary').disabled"));
  await run(`const select = document.querySelector('select[aria-label="Zielknoten"]'); select.selectedIndex = 1; select.dispatchEvent(new Event('change',{bubbles:true}));`);
  await wait(has('Plan › Alt'));
  assert(await run("document.querySelector('.dsh-preview .dsh-primary').disabled"));
  await button('Aktuelles Ziel bestätigen'); await wait("!document.querySelector('.dsh-preview .dsh-primary').disabled");
  assert(await run("document.documentElement.classList.contains('dark') && document.querySelector('dialog').lang === 'de'"));
  await snapshot('conflict'); await button('Verwerfen'); await close();
  assert.equal(await run(draft), source + '\n    Manuell');
  await run("Array.from(document.querySelectorAll('*')).find(e=>!e.children.length && e.textContent.trim()==='Zweites Dokument').click()");
  await open(); await wait(has('Aktuelle DSH-Sitzung')); await wait(has('Büro'));
  await button('Neue Sitzung'); await wait(has('Neue Arbeit'));
  await button('DSH folgen'); await wait(has('Büro'));
  failOnce = true; await click('dialog .dsh-primary'); await button('Sendeverlauf');
  await wait(has('Empfang unbestätigt')); assert.equal(await run(has('DO NOT DISPLAY')), false);
  await button('Erneut senden'); assert.equal(sends[1].clientRequestId, sends[2].clientRequestId);
  assert.equal(sends[1].expectedSessionId, second.sessionId); assert.equal(sends[2].sessionId, second.sessionId);
  await close(); version = 1; await open(); await button('Verbindung prüfen'); await wait(has('aktualisieren'));
  assert(await run("document.querySelector('dialog .dsh-primary').disabled"));
  console.log('DSH desktop passed: zh/en, pin, follow, new, retry, save-only, session/file, selection, undo/redo, conflict, persistence, v1 guard');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
