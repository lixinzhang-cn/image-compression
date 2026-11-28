'use strict';

const byId = id => document.getElementById(id);
const picker = byId('picker');
const drop = byId('drop');
const settings = byId('settings');
const status = byId('status');
const entries = [];
const extensions = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };
let busy = false;
let active = null;
const compare = byId('comparison');
const split = byId('split');
const formatButtons = Array.from(settings.querySelectorAll('[data-format]'));

split.addEventListener('input', () => compare.style.setProperty('--split', split.value + '%'));

function showImage(node, url) {
  if (url && node.getAttribute('src') !== url) node.src = url;
  if (!url) node.removeAttribute('src');
  node.hidden = !url;
}

function renderPreview() {
  if (!entries.includes(active)) active = entries.find(entry => entry.image) || null;
  const output = active?.output;
  byId('empty').hidden = Boolean(active);
  byId('add-more').hidden = !active;
  compare.hidden = !active;
  compare.classList.toggle('has-output', Boolean(output));
  split.hidden = !output;
  showImage(byId('original-view'), active?.url);
  showImage(byId('output-view'), output?.url);
  if (active) byId('original-label').textContent = '原图 · ' + active.image.naturalWidth + ' × ' + active.image.naturalHeight;
  const outputLabel = byId('output-label');
  outputLabel.hidden = !output;
  if (output) outputLabel.textContent = '压缩后 · ' + output.width + ' × ' + output.height;
  byId('original-size').textContent = active ? size(active.file.size) : '—';
  byId('output-size').textContent = output ? size(output.blob.size) : '—';
  byId('download-current').disabled = busy || !output;
  const delta = byId('delta');
  const savings = output ? (1 - output.blob.size / active.file.size) * 100 : 0;
  byId('delta-label').textContent = savings < 0 ? '增大' : '节省';
  delta.textContent = output ? Math.abs(savings).toFixed(1) + '%' : '—';
  delta.classList.toggle('positive', savings > 0);
  delta.classList.toggle('negative', savings < 0);
  for (const entry of entries) entry.select.setAttribute('aria-pressed', String(entry === active));
}

function size(bytes) {
  if (bytes < 1024) return bytes + ' 字节';
  if (bytes < 1024 ** 2) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 ** 2).toFixed(1) + ' MB';
}

function update(message) {
  const outputs = entries.filter(entry => entry.output).length;
  byId('choose').disabled = busy;
  byId('add-more').disabled = busy;
  byId('clear').hidden = !entries.length;
  byId('clear').disabled = busy;
  byId('zip').hidden = !outputs;
  byId('zip').disabled = busy;
  for (const input of settings.querySelectorAll('input, select')) {
    input.disabled = busy || (input.id === 'quality' && byId('format').value === 'image/png');
  }
  byId('quality-note').hidden = byId('format').value !== 'image/png';
  for (const entry of entries) entry.remove.disabled = busy;
  for (const button of formatButtons) {
    button.disabled = busy;
    button.setAttribute('aria-pressed', String(button.dataset.format === byId('format').value));
  }
  renderPreview();
  status.textContent = message ?? (entries.length
    ? entries.length + ' 张图片 · 已压缩 ' + outputs + ' 张'
    : '可一次添加多张图片。');
}

function clearOutput(entry) {
  if (entry.output) URL.revokeObjectURL(entry.output.url);
  entry.output = null;
}

function remove(entry) {
  clearOutput(entry);
  URL.revokeObjectURL(entry.url);
  entry.row.remove();
  entries.splice(entries.indexOf(entry), 1);
}

async function addFiles(files) {
  if (busy || !files.length) return;
  busy = true;
  update('正在读取图片…');
  try {
    for (const file of files) {
      const row = byId('image-row').content.firstElementChild.cloneNode(true);
      const entry = {
        file, row, url: URL.createObjectURL(file),
        remove: row.querySelector('.remove'), select: row.querySelector('.filename'),
        result: row.querySelector('.result')
      };
      entry.select.textContent = file.name;
      entry.select.disabled = true;
      entry.select.onclick = () => { active = entry; renderPreview(); };
      entry.remove.disabled = true;
      entry.remove.setAttribute('aria-label', '移除 ' + file.name);
      entry.remove.onclick = () => { remove(entry); update(); };
      entries.push(entry);
      byId('images').append(row);
      try {
        if (!file.size || (file.type && !file.type.startsWith('image/') &&
            !/\.(jpe?g|png|webp|avif|gif|svg|bmp|ico|apng)$/i.test(file.name))) throw new Error();
        const image = row.querySelector('.original');
        image.src = entry.url;
        await image.decode();
        if (!image.naturalWidth || !image.naturalHeight) throw new Error();
        entry.image = image;
        image.hidden = false;
        entry.select.disabled = false;
      } catch {
        entry.result.textContent = '无法打开此图片。文件可能已损坏，或浏览器不支持该格式。';
        entry.result.classList.add('error');
      }
    }
  } finally {
    busy = false;
    update();
  }
  if (entries.some(entry => entry.image)) settings.requestSubmit();
}

async function encode(image, options) {
  const scale = Math.min(1, options.width / image.naturalWidth, options.height / image.naturalHeight);
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  if (width * height > 32_000_000 || Math.max(width, height) > 32767) {
    throw new Error('请调小最大尺寸后重试。');
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext('2d', { alpha: options.format !== 'image/jpeg' });
    if (!ctx) throw new Error('浏览器无法创建画布，请尝试调小最大尺寸。');
    if (options.format === 'image/jpeg') {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, width, height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, options.format, options.quality));
    if (!blob) throw new Error('浏览器无法导出图片，请尝试调小最大尺寸。');
    if (blob.type !== options.format) throw new Error('当前浏览器不支持导出此格式。');
    return { blob, width, height };
  } finally {
    canvas.width = canvas.height = 1;
  }
}

settings.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  if (!settings.checkValidity()) {
    update('宽度和高度可留空，也可填写 1 至 32767 之间的整数。');
    return;
  }
  const options = {
    format: byId('format').value,
    quality: Number(byId('quality').value) / 100,
    width: Number(byId('width').value) || Infinity,
    height: Number(byId('height').value) || Infinity
  };
  const batch = entries.filter(entry => entry.image);
  busy = true;
  let completed = 0;
  let failures = 0;
  try {
    for (const entry of batch) {
      update('正在压缩第 ' + (completed + 1) + ' 张，共 ' + batch.length + ' 张…');
      clearOutput(entry);
      if (entry === active) renderPreview();
      entry.result.classList.remove('error');
      entry.result.textContent = '正在压缩…';
      try {
        const { blob, width, height } = await encode(entry.image, options);
        const name = entry.file.name.replace(/\.[^.]+$/, '') || '图片';
        entry.output = { blob, width, height, url: URL.createObjectURL(blob), name: name + '-压缩.' + extensions[options.format] };
        const percent = 100 * (1 - blob.size / entry.file.size);
        const savings = blob.size === entry.file.size ? '文件大小相同' :
          Math.abs(percent).toFixed(1) + (percent > 0 ? '% 变小' : '% 变大');
        entry.result.textContent = size(blob.size) + ' · ' + width + ' × ' + height + ' · ' + savings;
        if (entry === active) renderPreview();
      } catch (error) {
        failures++;
        entry.result.textContent = error instanceof DOMException ? '无法压缩这张图片，请更换图片或调小最大尺寸。' : error.message;
        entry.result.classList.add('error');
      }
      completed++;
    }
  } finally {
    busy = false;
    update((completed - failures) + ' 张已压缩' + (failures ? ' · ' + failures + ' 张压缩失败' : ''));
  }
});

byId('choose').onclick = byId('add-more').onclick = () => picker.click();
byId('download-current').onclick = () => {
  if (active?.output) download(active.output.url, active.output.name);
};
for (const button of formatButtons) {
  button.onclick = () => {
    if (byId('format').value === button.dataset.format) return;
    byId('format').value = button.dataset.format;
    byId('format').dispatchEvent(new Event('change', { bubbles: true }));
  };
}
byId('width-slider').oninput = () => {
  byId('width').value = Number(byId('width-slider').value) || '';
};
byId('width').oninput = () => {
  byId('width-slider').value = Number(byId('width').value) || 0;
};
picker.onchange = () => {
  const files = Array.from(picker.files);
  picker.value = '';
  addFiles(files);
};
byId('format').onchange = () => {
  const png = byId('format').value === 'image/png';
  byId('quality').disabled = png;
  byId('quality-note').hidden = !png;
  for (const button of formatButtons) button.setAttribute('aria-pressed', String(button.dataset.format === byId('format').value));
};
settings.addEventListener('change', () => {
  if (entries.some(entry => entry.image)) settings.requestSubmit();
});
byId('quality').oninput = () => { byId('quality-value').value = byId('quality').value + '%'; };
byId('clear').onclick = () => { for (const entry of [...entries]) remove(entry); update(); };
window.addEventListener('dragover', event => {
  if (event.dataTransfer.types.includes('Files')) event.preventDefault();
});
drop.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
  drop.classList.toggle('is-over', !busy);
});
drop.addEventListener('dragleave', event => {
  if (!drop.contains(event.relatedTarget)) drop.classList.remove('is-over');
});
window.addEventListener('drop', event => {
  if (!event.dataTransfer.files.length) return;
  event.preventDefault();
  drop.classList.remove('is-over');
  if (drop.contains(event.target)) addFiles(Array.from(event.dataTransfer.files));
});

function download(url, filename) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

async function crc32(blob) {
  let crc = 0xffffffff;
  const reader = blob.stream().getReader();
  while (true) {
    const { value, done } = await reader.read();
    if (done) return (crc ^ 0xffffffff) >>> 0;
    for (const byte of value) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  }
}

// ZIP store mode keeps the already-encoded images intact and avoids a dependency.
async function createZip(outputs) {
  const tooLarge = '这批图片超过了 ZIP 的大小限制，请单独下载或分批打包。';
  if (outputs.length > 65535) throw new Error(tooLarge);
  const files = [];
  const directory = [];
  const names = new Set();
  const encoder = new TextEncoder();
  let offset = 0;
  let directorySize = 0;
  for (const { name, blob } of outputs) {
    const safe = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    const dot = safe.lastIndexOf('.');
    let unique = safe;
    for (let index = 2; names.has(unique.toLowerCase()); index++) {
      unique = safe.slice(0, dot) + '-' + index + safe.slice(dot);
    }
    names.add(unique.toLowerCase());
    const filename = encoder.encode(unique);
    if (filename.length > 65535 || offset + 30 + filename.length + blob.size >= 0xffffffff) throw new Error(tooLarge);
    const crc = await crc32(blob);
    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0, 0x04034b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(6, 0x800, true);
    header.setUint16(12, 33, true);
    header.setUint32(14, crc, true);
    header.setUint32(18, blob.size, true);
    header.setUint32(22, blob.size, true);
    header.setUint16(26, filename.length, true);
    files.push(header.buffer, filename, blob);

    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    new Uint8Array(central.buffer, 6, 26).set(new Uint8Array(header.buffer, 4, 26));
    central.setUint32(42, offset, true);
    directory.push(central.buffer, filename);
    directorySize += 46 + filename.length;
    offset += 30 + filename.length + blob.size;
  }
  if (offset + directorySize + 22 >= 0xffffffff) throw new Error(tooLarge);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, outputs.length, true);
  end.setUint16(10, outputs.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...files, ...directory, end.buffer], { type: 'application/zip' });
}

byId('zip').onclick = async () => {
  if (busy) return;
  busy = true;
  update('正在打包…');
  let message = '已打包。';
  try {
    const zip = await createZip(entries.flatMap(entry => entry.output ? [entry.output] : []));
    const url = URL.createObjectURL(zip);
    download(url, '压缩图片.zip');
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch (error) {
    message = '打包失败。' + (error instanceof DOMException ? '请单独下载图片。' : error.message);
  } finally {
    busy = false;
    update(message);
  }
};