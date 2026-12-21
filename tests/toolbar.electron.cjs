// Run after build: verify the relocated toolbar controls in the real renderer layout.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

app.setPath('userData', path.join(app.getPath('temp'), 'mermind-toolbar-test-' + randomUUID()));
app.disableHardwareAcceleration();

const page = path.resolve(__dirname, '../dist/renderer/index.html');
const source = 'mindmap\n  Plan\n    Alpha\n    Beta';
const target = { sessionId: 'session-toolbar', title: 'Toolbar', pageLive: true };
let sends = [];
let pickImages = 0;

ipcMain.on('mermind:get-version', (event) => { event.returnValue = '0.2.1'; });
ipcMain.handle('mermind:update-get-state', () => ({ status: 'idle' }));
ipcMain.handle('mermind:recent-get', () => []);
ipcMain.handle('mermind:dsh-status', () => ({ ok: true, version: 2, canPrompt: true, canCreate: true, target }));
ipcMain.handle('mermind:dsh-send', (_, request) => {
  sends.push(request);
  return { ok: true, sessionId: request.sessionId, title: target.title, requestId: `mermind-${request.clientRequestId}` };
});
ipcMain.handle('mermind:dsh-command', () => ({ ok: true, sessionId: target.sessionId, phase: 'written' }));
ipcMain.handle('mermind:dsh-pick-images', () => { pickImages += 1; return { images: [], rejected: [] }; });

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1420, height: 900, useContentSize: true,
    webPreferences: {
      preload: path.resolve(__dirname, '../dist/preload/index.cjs'),
      partition: 'toolbar-test', offscreen: true, backgroundThrottling: false,
    },
  });
  const run = (js) => win.webContents.executeJavaScript(js);
  const wait = async (expr, timeout = 6000) => {
    const end = Date.now() + timeout;
    while (!await run(`Boolean(${expr})`)) {
      if (Date.now() > end) throw Error(`Timeout: ${expr}\n${await run('document.body.innerText.slice(-900)')}`);
      await delay(60);
    }
  };
  const click = async (selector) => {
    const el = `document.querySelector(${JSON.stringify(selector)})`;
    await wait(el);
    await run(`${el}.click()`);
    await delay(80);
  };

  const readLayout = () => {
    const bar = document.querySelector('[data-toolbar="main"]');
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return {
        left: Math.round(r.left * 100) / 100, right: Math.round(r.right * 100) / 100,
        top: Math.round(r.top * 100) / 100, bottom: Math.round(r.bottom * 100) / 100,
        width: Math.round(r.width * 100) / 100, height: Math.round(r.height * 100) / 100,
      };
    };
    return {
      viewportWidth: innerWidth,
      bar: { ...rect(bar), scrollWidth: bar.scrollWidth, clientWidth: bar.clientWidth, scrollLeft: bar.scrollLeft },
      controls: [...bar.querySelectorAll('button, select')].map((el) => ({
        control: el.getAttribute('data-toolbar-control'),
        tag: el.tagName,
        text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
        title: el.getAttribute('title') || '',
        aria: el.getAttribute('aria-label') || '',
        pressed: el.getAttribute('aria-pressed'),
        disabled: Boolean(el.disabled),
        ...rect(el),
      })),
    };
  };

  await win.loadFile(page);
  const tabs = [{ id: 'toolbar', title: 'Toolbar', filePath: 'Toolbar.mmd', code: source, savedCode: source }];
  await run(`localStorage.setItem('mermind:drafts:v1', ${JSON.stringify(JSON.stringify(tabs))});
    localStorage.setItem('mermind:prefs:v1', ${JSON.stringify(JSON.stringify({ lang: 'zh', darkMode: false }))});`);
  await win.loadFile(page);
  await wait(`document.querySelector('[data-toolbar="main"]')`);
  await wait(`document.querySelector('[data-toolbar-control="view-visual"]')`);
  await wait(`!document.querySelector('[data-toolbar-control="send-dsh"]').disabled`);
  await delay(150);

  const layout = await run(`(${readLayout.toString()})()`);
  const controls = layout.controls;
  const at = (control) => controls.find((c) => c.control === control);
  const indexOf = (control) => controls.findIndex((c) => c.control === control);

  // The four relocated controls sit in one run, directly left of 交互画布.
  const start = indexOf('export');
  assert.ok(start >= 0, 'export control exists');
  assert.deepEqual(
    controls.slice(start, start + 6).map((c) => c.control),
    ['export', 'attach-image', 'send-dsh', 'dsh-options', 'full-text', 'view-visual'],
    'moved controls must be contiguous and immediately before 交互画布',
  );
  assert.equal(at('view-visual').text, '交互画布');
  assert.equal(at('view-preview').text, 'Mermaid 原生预览');
  assert.equal(at('export').text, '导出');
  assert.equal(at('full-text').text, '完整文字');
  assert.match(at('attach-image').title, /^添加图片/);
  assert.match(at('send-dsh').aria, /^Gesamtes Diagramm senden/);

  // Visual x-order agrees with DOM order: 导出 → 添加图片 → 发送到DSH → 紧凑显示 → 交互画布.
  const moved = controls.slice(start, start + 6);
  for (let i = 0; i < moved.length - 1; i += 1) {
    assert.ok(moved[i].right <= moved[i + 1].left + 0.01,
      `${moved[i].control} must be left of ${moved[i + 1].control}`);
    assert.ok(Math.min(moved[i].bottom, moved[i + 1].bottom) - Math.max(moved[i].top, moved[i + 1].top) > 10,
      `${moved[i].control} and ${moved[i + 1].control} must share one toolbar row`);
  }
  assert.ok(at('full-text').right <= at('view-visual').left + 0.01, 'compact crawl must end before 交互画布');

  // Everything else follows to the right, in the pre-existing order.
  const tail = controls.slice(indexOf('view-visual'));
  assert.equal(tail.length, 11, 'expected the unchanged controls right of the canvas toggle');
  assert.equal(tail[0].control, 'view-visual');
  assert.equal(tail[1].control, 'view-preview');
  assert.equal(tail[2].text, '子节点');
  assert.equal(tail[3].text, '同级');
  assert.equal(tail[4].tag, 'SELECT');
  assert.match(tail[5].title, /^搜索节点/);
  assert.equal(tail[6].aria, '配色主题');
  assert.match(tail[7].title, /^适应画布/);
  assert.match(tail[8].title, /^切换亮\/暗外观/);
  assert.equal(tail[9].text, 'EN');
  assert.match(tail[10].title, /^快捷键/);
  for (let i = 1; i < tail.length; i += 1) assert.ok(tail[i].right > at('view-visual').left);
  for (let i = 0; i < tail.length - 1; i += 1) assert.ok(tail[i].right <= tail[i + 1].left + 0.01);

  // The moved controls still perform their actions.
  await click('[data-toolbar-control="full-text"]');
  assert.equal(await run(`document.querySelector('[data-toolbar-control="full-text"]').getAttribute('aria-pressed')`), 'true');
  assert.equal(JSON.parse(await run(`localStorage.getItem('mermind:prefs:v1')`)).fullTextLabels, true);

  await click('[data-toolbar-control="export"]');
  await wait(`Array.from(document.querySelectorAll('h2')).some((h) => h.textContent.includes('导出图表'))`);
  await run(`Array.from(document.querySelectorAll('div')).find((d) => d.className.includes?.('fixed inset-0 z-50'))?.click()`);
  await wait(`!Array.from(document.querySelectorAll('h2')).some((h) => h.textContent.includes('导出图表'))`);

  await click('[data-toolbar-control="attach-image"]');
  const pickDeadline = Date.now() + 5000;
  while (pickImages === 0 && Date.now() < pickDeadline) await delay(50);
  assert.equal(pickImages, 1, 'attach image control still opens the image picker');

  await click('[data-toolbar-control="send-dsh"]');
  const sendDeadline = Date.now() + 5000;
  while (sends.length === 0 && Date.now() < sendDeadline) await delay(50);
  assert.equal(sends.length, 1, 'send to DSH control still sends the active tab');
  assert.equal(sends[0].text, source);
  assert.equal(sends[0].expectedSessionId, target.sessionId);

  // Locale-independent attributes survive the language switch.
  await run(`Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === 'EN')?.click()`);
  await wait(`document.body.innerText.includes('Visual Canvas')`);
  assert.equal(await run(`document.querySelector('[data-toolbar-control="view-visual"]').textContent.trim()`), 'Visual Canvas');
  assert.equal(await run(`document.querySelector('[data-toolbar-control="export"]').textContent.trim()`), 'Export');
  assert.equal(await run(`document.querySelector('[data-toolbar-control="full-text"]').textContent.trim()`), 'Full Text');

  console.log('Toolbar layout passed: export, image, DSH send and full-text controls sit left of 交互画布; others keep order; actions intact in zh/en');
  app.exit(0);
}).catch((error) => { console.error(error); app.exit(1); });
