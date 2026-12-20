// Run after build:renderer. Measure the real SVG in Chromium, including flex layout.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const path = require('node:path');

app.setPath('userData', path.join(app.getPath('temp'), 'mermind-xychart-test'));
app.disableHardwareAcceleration();

const page = path.resolve(__dirname, '../dist/renderer/index.html');
const chart = 'xychart\n  x-axis [Jan, Feb, Mar]\n  y-axis 0 --> 100\n  bar [20, 80, 45]';

function luminance(rgb) {
  return rgb.match(/\d+/g).reduce((sum, component, i) => {
    const v = Number(component) / 255;
    const linear = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    return sum + [0.2126, 0.7152, 0.0722][i] * linear;
  }, 0);
}

async function measureChart() {
  const deadline = performance.now() + 10000;
  const selector = '[data-mermind-export="native-svg"] svg';
  while (!document.querySelector(selector)) {
    if (performance.now() > deadline) throw new Error('XY chart did not render');
    await new Promise(requestAnimationFrame);
  }
  const svg = document.querySelector(selector);
  const { width, height } = svg.getBoundingClientRect();
  const pane = svg.closest('section').getBoundingClientRect();
  const bars = [...svg.querySelectorAll('.plot rect')];
  return {
    width, height, paneWidth: pane.width, paneHeight: pane.height,
    background: getComputedStyle(svg.querySelector('.background')).fill,
    fill: bars.length ? getComputedStyle(bars[0]).fill : null,
    heights: bars.map(bar => bar.getBoundingClientRect().height),
  };
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1280, height: 900, useContentSize: true,
    webPreferences: { partition: 'xy-test', offscreen: true, backgroundThrottling: false },
  });
  const run = (js) => win.webContents.executeJavaScript(js);
  await win.loadFile(page);
  async function preview(diagramTheme, code) {
    const tabs = [{ id: 'xy', title: 'XY', code, savedCode: code }];
    const seed = { 'mermind:drafts:v1': tabs, 'mermind:prefs:v1': { diagramTheme } };
    await run(`for (const [key, value] of Object.entries(${JSON.stringify(seed)})) {
      localStorage.setItem(key, JSON.stringify(value));
    }`);
    await win.loadFile(page);
    return run(`(${measureChart})()`);
  }

  for (const theme of ['clean-light', 'ocean-blue', 'warm-paper', 'modern-dark']) {
    const code = theme === 'warm-paper' ? chart.replace('xychart', 'xychart-beta') : chart;
    const result = await preview(theme, code);
    assert.equal(result.heights.length, 3, `${theme}: expected three bars`);
    const [jan, feb, mar] = result.heights;
    assert.ok(feb > mar && mar > jan && jan > 0, `${theme}: incorrect bar heights`);
    const [lo, hi] = [result.fill, result.background].map(luminance).sort((a, b) => a - b);
    const contrast = (hi + 0.05) / (lo + 0.05);
    assert.ok(contrast >= 3, `${theme}: bar contrast ${contrast.toFixed(2)}:1 on ${result.background}`);
    assert.ok(Math.abs(result.width - 700) < 1, `${theme}: chart shrank to ${result.width}px`);
  }

  const custom = await preview('clean-light', `---
config:
  themeVariables:
    xyChart:
      plotColorPalette: '#129944'
---
${chart}`);
  assert.equal(custom.fill, 'rgb(18, 153, 68)');
  const dark = await preview('clean-light', `---\nconfig:\n  theme: dark\n---\n${chart}`);
  assert.ok(luminance(dark.background) < 0.1, 'Document theme must take precedence');

  for (const [width, height] of [[800, 720], [1280, 520]]) {
    win.setContentSize(width, height);
    const small = await preview('clean-light', chart);
    assert.ok(small.width > 300 && small.width < small.paneWidth, 'Chart should fit the pane width');
    assert.ok(small.height > 0 && small.height < small.paneHeight, 'Chart should fit the pane height');
  }
  console.log('XY chart preview passed: themes, contrast, sizing and document overrides');
  app.exit(0);
}).catch(error => {
  console.error(error);
  app.exit(1);
});
