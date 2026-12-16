/** Small local SVG chart. No runtime CDN and no third-party chart code. */

function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}

export function lineChartSvg(series, { aria = 'Chart', width = 340, height = 150 } = {}) {
  const usable = (series || [])
    .map((item) => ({
      ...item,
      points: (item.points || []).filter((point) => point.y != null && Number.isFinite(Number(point.y))),
    }))
    .filter((item) => item.points.length);
  const ys = usable.flatMap((item) => item.points.map((point) => Number(point.y)));
  if (!ys.length) return '';
  const pad = 22;
  const min = Math.min(...ys);
  const max = Math.max(...ys);
  const span = max - min || 1;
  const labels = [...new Set(usable.flatMap((item) => item.points.map((point) => point.label)))];
  const xOf = (label, index, count) => {
    if (count <= 1) return width / 2;
    const at = Math.max(0, labels.indexOf(label));
    const slots = Math.max(1, labels.length - 1);
    return pad + ((at === -1 ? index : at) / slots) * (width - pad * 2);
  };
  const yOf = (value) => pad + (1 - (Number(value) - min) / span) * (height - pad * 2);
  const paths = usable.map((item) => {
    const coords = item.points.map((point, index) => ({
      x: xOf(point.label, index, item.points.length),
      y: yOf(point.y),
      point,
    }));
    const d = coords.map((coord, index) => `${index ? 'L' : 'M'}${coord.x.toFixed(1)},${coord.y.toFixed(1)}`).join(' ');
    const dots = coords.map((coord) => `<circle cx="${coord.x.toFixed(1)}" cy="${coord.y.toFixed(1)}" r="3.2" fill="${item.color}"><title>${escapeText(coord.point.label)} · ${escapeText(coord.point.y)}</title></circle>`).join('');
    return `<path d="${d}" fill="none" stroke="${item.color}" stroke-width="2.4"/>${dots}`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeText(aria)}">
    <line x1="${pad}" y1="${height - pad}" x2="${width - pad}" y2="${height - pad}" stroke="#314036"/>
    ${paths}
    <text x="${pad}" y="14" fill="#9aab9c" font-size="11">${escapeText(Math.round(max * 10) / 10)}</text>
    <text x="${pad}" y="${height - 6}" fill="#9aab9c" font-size="11">${escapeText(Math.round(min * 10) / 10)}</text>
  </svg>`;
}
