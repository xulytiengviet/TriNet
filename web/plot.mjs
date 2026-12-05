import { ALPHABET, toTrits } from '../trinet/tokens.mjs';

const svgNS = 'http://www.w3.org/2000/svg';
const colors = ['#ae9bff', '#66d9ff', '#57e1c5', '#ffb875', '#ff95cc', '#8faeff'];
export const sign = t => t === 1 ? '+1' : t === -1 ? '−1' : '0';
function svg(tag, attrs, label) {
  const node = document.createElementNS(svgNS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (label != null) node.textContent = label;
  return node;
}

function chart(groups, width) {
  const x = 30, step = (width - x - 2) / groups.length, y = t => 65 - t * 42;
  const root = svg('svg', { class: 'chart', role: 'img', width, height: 158 });
  root.append(svg('title', {}, groups.map(g => g.char + ': ' + g.trits.join(', ')).join(' / ')));
  for (const level of [1, 0, -1]) {
    root.append(svg('line', { x1: x, y1: y(level), x2: width, y2: y(level), class: 'guide' }));
    root.append(svg('text', { x: 17, y: y(level) + 4, 'text-anchor': 'end', class: 'level' }, sign(level)));
  }
  groups.forEach(({ char, id, trits }, j) => {
    const start = x + j * step, color = colors[j % colors.length];
    const column = svg('g', {});
    column.append(svg('title', {}, char + ' · ID ' + id + ' · ' + trits.map(sign).join(', ')));
    if (j) column.append(svg('line', { x1: start, x2: start, y1: 5, y2: 153, class: 'divider' }));
    const dots = [];
    let d = 'M ' + start + ' ' + y(trits[0]);
    for (let t = 0; t < 3; t++) {
      const cx = start + step * (2 * t + 1) / 6, cy = y(trits[t]);
      d += ' V ' + cy + ' H ' + (start + step * (t + 1) / 3);
      dots.push(svg('circle', { cx, cy, r: 3.7, stroke: color, class: 'point' }));
    }
    if (groups[j + 1]) d += ' V ' + y(groups[j + 1].trits[0]);
    for (const [weight, opacity] of [[12, .06], [6, .11], [2.4, 1]]) {
      column.append(svg('path', { d, fill: 'none', stroke: color, 'stroke-width': weight,
        'stroke-linejoin': 'round', 'stroke-opacity': opacity }));
    }
    column.append(...dots, svg('text', {
      x: start + step / 2, y: 145, 'text-anchor': 'middle', fill: color, class: 'letter'
    }, char));
    root.append(column);
  });
  return root;
}

function table(groups) {
  const grid = document.createElement('table');
  const row = grid.createTHead().insertRow();
  for (const title of ['Ký hiệu', 'ID', '×9', '×3', '×1']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = title;
    row.append(th);
  }
  const body = grid.createTBody();
  for (const { char, id, trits } of groups) {
    const tr = body.insertRow();
    for (const value of [char, id, ...trits.map(sign)]) tr.insertCell().textContent = value;
  }
  return grid;
}

export function plot(container, code, asTable) {
  if (!code || !/^[a-z]+$/i.test(code)) {
    container.textContent = 'Chọn một âm tiết có mã CVNSS4.0 để xem trit.';
    return;
  }
  const groups = [...code.toLowerCase()].map(char => {
    const id = ALPHABET.indexOf(char);
    return { char, id, trits: toTrits(id) };
  });
  container.replaceChildren(asTable ? table(groups) :
    chart(groups, Math.max(container.clientWidth, 30 + groups.length * 44)));
}
