/**
 * bb-view.js — Scoped, Zero-Dependency Breadboard Interactive View (ES Module)
 * Exports: mountBreadboard(host, netlist, opts) -> { update, setDark, getResult, destroy }
 * Strictly scoped to host (.bb-root), zero globals, all user text escaped.
 */

import {
  layoutBreadboard,
  PKG_LABELS,
  IS_DIP14,
  IS_DEP,
  resistorBands,
  ceramicCode,
} from './bb-core.js';

const ROWS_TOP = ['a', 'b', 'c', 'd', 'e'];
const ROWS_BOT = ['f', 'g', 'h', 'i', 'j'];

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => (
    ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'
  ));
}

function elNS(tag, attrs = {}, parent = null) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (parent) parent.appendChild(e);
  return e;
}

const MONO = 'ui-monospace,monospace';
function svgTxt(parent, x, y, text, fill, sz, extra = {}) {
  elNS('text', { x, y, fill, 'font-size': sz, 'font-weight': 800, 'text-anchor': 'middle', 'font-family': MONO, ...extra }, parent).textContent = text;
}
function svgHalo(parent, x, y, text, sz = 8.4, extra = {}) {
  svgTxt(parent, x, y, text, '#0f172a', sz, { 'font-weight': 900, stroke: '#faf7f0', 'stroke-width': 2.6, 'paint-order': 'stroke', ...extra });
}

function roundedOrthoPath(pts, radius = 5.5) {
  if (pts.length < 2) return '';
  if (pts.length === 2) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1];
    const v1x = p0.x - p1.x, v1y = p0.y - p1.y, l1 = Math.hypot(v1x, v1y);
    const v2x = p2.x - p1.x, v2y = p2.y - p1.y, l2 = Math.hypot(v2x, v2y);
    const r = Math.min(radius, l1 * 0.45, l2 * 0.45);
    const ax = p1.x + (v1x / Math.max(1e-6, l1)) * r, ay = p1.y + (v1y / Math.max(1e-6, l1)) * r;
    const bx = p1.x + (v2x / Math.max(1e-6, l2)) * r, by = p1.y + (v2y / Math.max(1e-6, l2)) * r;
    d += ` L ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

const STYLES = `.bb-root{--bb-bg:#f6f3eb;--bb-panel:#fffdf8;--bb-panel2:#f1ece0;--bb-ink:#1b2129;--bb-muted:#5d6776;--bb-line:#dad2c1;--bb-accent:#0f766e;--bb-accent-soft:rgba(15,118,110,.12);--bb-ok:#15803d;--bb-warn:#b45309;--bb-err:#b91c1c;font-family:"Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif;color:var(--bb-ink);background:var(--bb-bg);border:1px solid var(--bb-line);border-radius:14px;padding:12px;display:flex;flex-direction:column;gap:10px;box-sizing:border-box}
.bb-root *{box-sizing:border-box}
.bb-root.bb-dark{--bb-bg:#0c111b;--bb-panel:#131a29;--bb-panel2:#1a2438;--bb-ink:#e8eef7;--bb-muted:#93a2b8;--bb-line:#28354d;--bb-accent:#2dd4bf;--bb-accent-soft:rgba(45,212,191,.16);--bb-ok:#4ade80;--bb-warn:#fbbf24;--bb-err:#f87171}
.bb-root .bb-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.bb-root .bb-toolbar select,.bb-root .bb-toolbar button,.bb-root .bb-step-bar button,.bb-root .bb-too-small button{font-family:inherit;font-size:12px;font-weight:700;padding:5px 9px;border-radius:8px;border:1px solid var(--bb-line);background:var(--bb-panel);color:var(--bb-ink);cursor:pointer}
.bb-root .bb-toolbar button:hover,.bb-root .bb-toolbar select:hover,.bb-root .bb-step-bar button:hover{border-color:var(--bb-accent)}
.bb-root .bb-btn-primary{background:var(--bb-accent)!important;color:#fff!important;border-color:var(--bb-accent)!important}
.bb-root.bb-dark .bb-btn-primary{color:#04211e!important}
.bb-root .bb-btn-active{background:var(--bb-accent-soft)!important;border-color:var(--bb-accent)!important;color:var(--bb-accent)!important}
.bb-root .bb-spacer{flex:1}
.bb-root .bb-lvs{display:flex;flex-wrap:wrap;align-items:center;gap:7px;padding:7px 11px;border-radius:10px;font-size:12px;font-weight:700;border:1px solid var(--bb-line);background:var(--bb-panel2)}
.bb-root .bb-lvs-ok{border-color:rgba(21,128,61,.45);color:var(--bb-ok);background:rgba(21,128,61,.08)}
.bb-root .bb-lvs-warn{border-color:rgba(180,83,9,.45);color:var(--bb-warn);background:rgba(180,83,9,.09)}
.bb-root .bb-lvs-err{border-color:rgba(185,28,28,.45);color:var(--bb-err);background:rgba(185,28,28,.09)}
.bb-root .bb-pill{font-size:10.8px;padding:2px 7px;border-radius:999px;background:var(--bb-panel);border:1px solid var(--bb-line);color:var(--bb-muted);font-weight:700}
.bb-root .bb-warn-bar{display:flex;flex-direction:column;gap:3px;padding:7px 11px;border-radius:10px;font-size:11.8px;line-height:1.45;font-weight:600;border:1px solid rgba(180,83,9,.42);background:rgba(180,83,9,.08);color:var(--bb-warn)}
.bb-root .bb-warn-info{color:var(--bb-muted)}
.bb-root .bb-step-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:9px 12px;border-radius:12px;background:var(--bb-panel);border:1.5px solid var(--bb-accent)}
.bb-root .bb-step-body{flex:1;min-width:260px;display:flex;flex-direction:column;gap:5px}
.bb-root .bb-step-title{font-size:13px;font-weight:800;color:var(--bb-ink)}
.bb-root .bb-step-hint{font-size:11.5px;color:var(--bb-muted)}
.bb-root .bb-pin-chips{display:flex;flex-wrap:wrap;gap:5px}
.bb-root .bb-pin-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:7px;background:var(--bb-accent-soft);border:1px solid var(--bb-accent);font-size:11.5px;font-weight:800;color:var(--bb-ink)}
.bb-root .bb-pin-chip code{font-family:ui-monospace,Consolas,monospace;color:var(--bb-accent)}
.bb-root .bb-body{display:grid;grid-template-columns:1fr 270px;gap:11px;align-items:start}
.bb-root .bb-board-card,.bb-root .bb-side-card{background:var(--bb-panel);border:1px solid var(--bb-line);border-radius:12px;padding:10px 11px}
.bb-root .bb-board-card{overflow-x:auto;min-width:0}
.bb-root .bb-board-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px}
.bb-root .bb-board-title{font-size:12px;font-weight:800;color:var(--bb-muted)}
.bb-root .bb-legend{display:flex;flex-wrap:wrap;gap:4px;font-size:10.6px;color:var(--bb-muted)}
.bb-root .bb-leg-item{display:inline-flex;align-items:center;gap:4px;padding:1.5px 6px;border-radius:999px;border:1px solid var(--bb-line);cursor:pointer;user-select:none}
.bb-root .bb-leg-item.bb-hi{border-color:var(--bb-accent);background:var(--bb-accent-soft);color:var(--bb-ink);font-weight:700}
.bb-root .bb-swatch{width:8px;height:8px;border-radius:50%;display:inline-block;border:1px solid rgba(0,0,0,.22)}
.bb-root .bb-svg{width:100%;min-width:780px;height:auto;display:block;user-select:none}
.bb-root .bb-too-small{padding:34px 20px;text-align:center;border-radius:10px;background:var(--bb-panel2);border:2px dashed var(--bb-warn);display:flex;flex-direction:column;align-items:center;gap:10px}
.bb-root .bb-too-small h3{margin:0;font-size:15px;font-weight:900;color:var(--bb-warn)}
.bb-root .bb-too-small p{margin:0;font-size:12.4px;max-width:520px;line-height:1.55}
.bb-root .bb-side{display:flex;flex-direction:column;gap:9px}
.bb-root .bb-side-head{font-size:11.8px;font-weight:800;color:var(--bb-muted);margin-bottom:6px;display:flex;align-items:center;justify-content:space-between}
.bb-root .bb-detail{font-size:11.8px;line-height:1.5}
.bb-root .bb-muted{color:var(--bb-muted)}
.bb-root .bb-mono{font-family:ui-monospace,Consolas,monospace;font-weight:800}
.bb-root .bb-bom{display:flex;flex-direction:column;gap:4px;max-height:390px;overflow-y:auto}
.bb-root .bb-bom-item{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:4px 7px;border-radius:8px;background:var(--bb-panel2);border:1px solid transparent;cursor:pointer;font-size:11.4px}
.bb-root .bb-bom-item:hover,.bb-root .bb-bom-item.bb-hi{border-color:var(--bb-accent);background:var(--bb-accent-soft)}
.bb-root .bb-bom-sub{font-size:10px;color:var(--bb-muted);font-family:ui-monospace,Consolas,monospace}
.bb-root .bb-bands{display:inline-flex;gap:2px;vertical-align:middle;margin-left:4px}
.bb-root .bb-band{width:6px;height:10px;border-radius:2px;border:1px solid rgba(0,0,0,.22);display:inline-block}
.bb-root .bb-part{cursor:pointer;transition:opacity .15s}
.bb-root .bb-part:hover{filter:drop-shadow(0 0 6px rgba(15,118,110,.7))}
.bb-root .bb-wire{cursor:pointer;transition:opacity .15s}
.bb-root .bb-dimmed{opacity:.14!important}
.bb-root .bb-pulse{animation:bbRingPulse 1.1s ease-in-out infinite}
@keyframes bbRingPulse{0%,100%{stroke-opacity:.65}50%{stroke-opacity:1}}`;

function drawRealisticPart(g, pl, geom, showValues) {
  const p = pl.part, sfx = pl.board === 1 ? '2' : '';
  const yE = geom.rowY['e' + sfx], yF = geom.rowY['f' + sfx], yT = geom.rowY['TRENCH' + sfx];

  if (IS_DIP14(p.pkg) || p.pkg === 'DIP8_LM741' || IS_DEP(p.pkg)) {
    const is14 = IS_DIP14(p.pkg), n = is14 ? 7 : 4, x1 = geom.colX(pl.col), x2 = geom.colX(pl.col + n - 1);
    for (let dc = 0; dc < n; dc++) {
      const px = geom.colX(pl.col + dc);
      elNS('rect', { x: px - 2.1, y: yE - 3, width: 4.2, height: 12, rx: 1, fill: '#cbd5e1', stroke: '#64748b', 'stroke-width': 0.7 }, g);
      elNS('rect', { x: px - 2.1, y: yF - 9, width: 4.2, height: 12, rx: 1, fill: '#cbd5e1', stroke: '#64748b', 'stroke-width': 0.7 }, g);
    }
    const depStyle = {
      DEP_VCVS: { fill: '#0e3a4d', accent: '#22d3ee', tag: 'VCVS' },
      DEP_VCCS: { fill: '#0c3b32', accent: '#2dd4bf', tag: 'VCCS' },
      DEP_CCVS: { fill: '#2e1065', accent: '#c084fc', tag: 'CCVS' },
      DEP_CCCS: { fill: '#1e1b4b', accent: '#818cf8', tag: 'CCCS' },
    }[p.pkg];
    const rAttrs = { x: x1 - 7, y: yE + 6, width: (x2 - x1) + 14, height: (yF - yE) - 12, rx: 3, fill: depStyle ? depStyle.fill : '#181c24', stroke: depStyle ? depStyle.accent : '#090b10', 'stroke-width': depStyle ? 1.5 : 1.2 };
    if (depStyle) rAttrs['stroke-dasharray'] = '3.5 2';
    elNS('rect', rAttrs, g);
    if (is14) {
      const gCol = { IC_NOT: '#f43f5e', IC_AND: '#3b82f6', IC_NAND: '#8b5cf6', IC_OR: '#10b981', IC_NOR: '#f59e0b', IC_XOR: '#06b6d4' }[p.pkg] || '#38bdf8';
      elNS('rect', { x: x1 - 5, y: yE + 7.2, width: (x2 - x1) + 10, height: 2.2, rx: 1, fill: gCol }, g);
    }
    elNS('path', { d: `M ${x1 - 7} ${yT - 6} A 6 6 0 0 1 ${x1 - 7} ${yT + 6}`, fill: '#334155' }, g);
    elNS('circle', { cx: x1, cy: yF - 11, r: 2.1, fill: '#e2e8f0' }, g);
    for (let dc = 0; dc < n; dc++) {
      const px = geom.colX(pl.col + dc);
      svgTxt(g, px, yF - 14.5, String(dc + 1), '#94a3b8', 6.4, { 'font-weight': 700 });
      svgTxt(g, px, yE + (is14 ? 15.5 : 14.5), String(n * 2 - dc), '#94a3b8', 6.4, { 'font-weight': 700 });
    }
    const bodyTxt = is14
      ? (showValues ? `${p.ref} ${p.val} (${p.gateName})` : p.ref)
      : (depStyle ? (showValues ? `${p.ref} ${depStyle.tag}` : p.ref) : (showValues ? `${p.ref} ${p.val}` : p.ref));
    svgTxt(g, (x1 + x2) / 2 + 2, yT + 3.1, bodyTxt, '#f8fafc', depStyle ? 7.4 : 8.5);
    if (depStyle && showValues) svgHalo(g, (x1 + x2) / 2, yE - 7, `[示意] ${p.val}`, 7.5);
    return;
  }

  if (p.pkg === 'SWITCH_TACT' || p.pkg === 'DIP_SW_IN') {
    const x1 = geom.colX(pl.col), x2 = geom.colX(pl.col + 2), mx = (x1 + x2) / 2;
    for (const px of [x1, x2]) {
      elNS('rect', { x: px - 2.3, y: yE - 3, width: 4.6, height: 14, rx: 1, fill: '#cbd5e1', stroke: '#64748b', 'stroke-width': 0.7 }, g);
      elNS('rect', { x: px - 2.3, y: yF - 11, width: 4.6, height: 14, rx: 1, fill: '#cbd5e1', stroke: '#64748b', 'stroke-width': 0.7 }, g);
    }
    if (p.pkg === 'DIP_SW_IN') {
      elNS('rect', { x: mx - 18, y: yT - 17, width: 36, height: 34, rx: 4, fill: '#1d4ed8', stroke: '#1e3a8a', 'stroke-width': 1.2 }, g);
      elNS('rect', { x: mx - 10, y: yT - 10, width: 20, height: 20, rx: 2, fill: '#0f172a' }, g);
      elNS('rect', { x: mx - 8, y: yT - 9, width: 16, height: 9, rx: 1.5, fill: '#f8fafc' }, g);
      svgTxt(g, mx, yT + 8, 'IN', '#93c5fd', 6.5, { 'font-weight': 900 });
    } else {
      elNS('rect', { x: mx - 18, y: yT - 18, width: 36, height: 36, rx: 4, fill: '#cbd5e1', stroke: '#475569', 'stroke-width': 1.2 }, g);
      elNS('rect', { x: mx - 14, y: yT - 14, width: 28, height: 28, rx: 3, fill: '#334155' }, g);
      elNS('circle', { cx: mx, cy: yT, r: 9.2, fill: '#0f172a', stroke: '#64748b', 'stroke-width': 1.1 }, g);
    }
    svgHalo(g, mx, yE - 8, showValues ? `${p.ref} ${p.val}` : p.ref, 8.6);
    return;
  }

  if (['TO92_NPN', 'TO92_PNP', 'TO220_MOSFET', 'POT_TRIM'].includes(p.pkg)) {
    const x1 = geom.colX(pl.col), x2 = geom.colX(pl.col + 1), x3 = geom.colX(pl.col + 2);
    const y = geom.rowY[pl.pinHoles[0].row], dir = pl.side === 'U' ? -1 : 1, by = y + dir * 13;
    const pinLbls = p.pkg === 'TO220_MOSFET' ? ['G', 'D', 'S'] : (p.pkg === 'POT_TRIM' ? ['1', 'W', '3'] : ['E', 'B', 'C']);
    for (let i = 0; i < 3; i++) {
      const px = [x1, x2, x3][i];
      elNS('line', { x1: px, y1: y, x2: x2 + (px - x2) * 0.55, y2: by, stroke: '#cbd5e1', 'stroke-width': 2.2, 'stroke-linecap': 'round' }, g);
      elNS('circle', { cx: px, cy: y, r: 2.1, fill: '#e2e8f0', stroke: '#475569', 'stroke-width': 0.7 }, g);
      svgHalo(g, px, y - dir * 8.5, pinLbls[i], 8.0);
    }
    if (p.pkg === 'POT_TRIM') {
      elNS('rect', { x: x2 - 14, y: by - 11, width: 28, height: 22, rx: 3, fill: '#2563eb', stroke: '#1d4ed8', 'stroke-width': 1.1 }, g);
      elNS('circle', { cx: x2, cy: by, r: 7.5, fill: '#f8fafc', stroke: '#93c5fd', 'stroke-width': 1 }, g);
      elNS('path', { d: `M ${x2 - 4.5} ${by} L ${x2 + 4.5} ${by} M ${x2} ${by - 4.5} L ${x2} ${by + 4.5}`, stroke: '#64748b', 'stroke-width': 1.5 }, g);
    } else if (p.pkg === 'TO220_MOSFET') {
      elNS('rect', { x: x2 - 14, y: dir > 0 ? by + 3 : by - 13, width: 28, height: 10, rx: 2, fill: '#cbd5e1', stroke: '#64748b', 'stroke-width': 1 }, g);
      elNS('rect', { x: x2 - 14, y: by - 7, width: 28, height: 12, rx: 2, fill: '#18181b', stroke: '#000', 'stroke-width': 1 }, g);
      svgTxt(g, x2, by + 1.5, p.ref, '#f8fafc', 7.0);
    } else {
      elNS('path', { d: `M ${x2 - 13} ${by} A 13 10.5 0 1 1 ${x2 + 13} ${by} L ${x2 + 11} ${by + 5.5} L ${x2 - 11} ${by + 5.5} Z`, fill: '#1e222a', stroke: p.pkg === 'TO92_PNP' ? '#38bdf8' : '#090b10', 'stroke-width': p.pkg === 'TO92_PNP' ? 1.5 : 1 }, g);
      svgTxt(g, x2, by - 0.5, p.ref, p.pkg === 'TO92_PNP' ? '#7dd3fc' : '#f8fafc', 7.4);
    }
    if (showValues) svgHalo(g, x2, by + (dir > 0 ? 18 : -14), p.pkg === 'POT_TRIM' ? `${p.ref} ${p.val}` : p.val, 8.0);
    return;
  }

  // 2-pin components
  const [h1, h2] = pl.pinHoles;
  const x1 = geom.colX(h1.col), y1 = geom.rowY[h1.row], x2 = geom.colX(h2.col), y2 = geom.rowY[h2.row];
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, ang = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI, len = Math.hypot(x2 - x1, y2 - y1);

  elNS('line', { x1, y1, x2, y2, stroke: '#94a3b8', 'stroke-width': 2.6, 'stroke-linecap': 'round' }, g);
  elNS('line', { x1, y1, x2, y2, stroke: '#f1f5f9', 'stroke-width': 1.0, 'stroke-linecap': 'round' }, g);
  elNS('circle', { cx: x1, cy: y1, r: 2.2, fill: '#e2e8f0', stroke: '#475569', 'stroke-width': 0.7 }, g);
  elNS('circle', { cx: x2, cy: y2, r: 2.2, fill: '#e2e8f0', stroke: '#475569', 'stroke-width': 0.7 }, g);

  const grp = elNS('g', { transform: `translate(${mx.toFixed(1)},${my.toFixed(1)}) rotate(${ang.toFixed(1)})` }, g);

  if (p.pkg === 'RES_AXIAL') {
    const bw = Math.min(35, Math.max(24, len * 0.56)), bh = 11.6;
    elNS('rect', { x: -bw / 2, y: -bh / 2, width: bw, height: bh, rx: 4.5, fill: '#e2c593', stroke: '#9e7d47', 'stroke-width': 1 }, grp);
    const xs = [-bw * 0.30, -bw * 0.12, bw * 0.06, bw * 0.28];
    resistorBands(p.val).forEach((b, i) => elNS('rect', { x: xs[i] - 1.9, y: -bh / 2 + 0.5, width: 3.8, height: bh - 1, fill: b.hex }, grp));
    elNS('rect', { x: -bw / 2 + 3, y: -bh / 2 + 1.4, width: bw - 6, height: 2, rx: 1, fill: 'rgba(255,255,255,0.42)' }, grp);
  } else if (p.pkg === 'IND_AXIAL') {
    const bw = Math.min(35, Math.max(24, len * 0.56));
    elNS('rect', { x: -bw / 2, y: -6.2, width: bw, height: 12.4, rx: 5.2, fill: '#22c55e', stroke: '#15803d', 'stroke-width': 1 }, grp);
    for (const bx of [-8, -2, 4, 9]) elNS('rect', { x: bx, y: -5.6, width: 2.5, height: 11.2, fill: '#b45309', opacity: 0.85 }, grp);
  } else if (p.pkg === 'CAP_ELEC') {
    elNS('circle', { cx: 0, cy: 0, r: 10.6, fill: '#1d4ed8', stroke: '#1e3a8a', 'stroke-width': 1.2 }, grp);
    elNS('path', { d: 'M 5 -9.1 A 10.6 10.6 0 0 1 5 9.1 L 2 9.1 L 2 -9.1 Z', fill: '#e2e8f0', opacity: 0.92 }, grp);
    elNS('circle', { cx: 0, cy: 0, r: 5.4, fill: '#cbd5e1', stroke: '#64748b', 'stroke-width': 0.7 }, grp);
  } else if (p.pkg === 'CAP_CER') {
    elNS('ellipse', { cx: 0, cy: 0, rx: 10.4, ry: 7.4, fill: '#ea580c', stroke: '#9a3412', 'stroke-width': 1 }, grp);
    svgTxt(grp, 0, 2.4, ceramicCode(p.val), '#fff7ed', 6.5, { 'font-weight': 900 });
  } else if (p.pkg === 'CAP_MYLAR') {
    elNS('rect', { x: -12.5, y: -8.5, width: 25, height: 17, rx: 6.5, fill: '#15803d', stroke: '#14532d', 'stroke-width': 1.1 }, grp);
    svgTxt(grp, 0, 3.0, ceramicCode(p.val) + 'K', '#ecfdf5', 6.6, { 'font-weight': 900 });
  } else if (p.pkg === 'DIODE_DO41') {
    elNS('rect', { x: -13.5, y: -5.2, width: 27, height: 10.4, rx: 2.6, fill: '#18181b', stroke: '#000', 'stroke-width': 1 }, grp);
    elNS('rect', { x: 6, y: -4.7, width: 3.8, height: 9.4, fill: '#e2e8f0' }, grp);
  } else if (p.pkg === 'LED_5MM' || p.pkg === 'LED_OUT') {
    const isG = p.pkg === 'LED_OUT';
    elNS('circle', { cx: 0, cy: 0, r: 13.5, fill: isG ? 'rgba(16,185,129,0.28)' : 'rgba(239,68,68,0.24)' }, grp);
    elNS('circle', { cx: 0, cy: 0, r: 8.6, fill: isG ? '#10b981' : '#ef4444', stroke: isG ? '#065f46' : '#991b1b', 'stroke-width': 1.1 }, grp);
    elNS('line', { x1: 7.6, y1: -4.0, x2: 7.6, y2: 4.0, stroke: isG ? '#064e3b' : '#7f1d1d', 'stroke-width': 1.5 }, grp);
  } else if (p.pkg === 'BUZZER_PIEZO') {
    elNS('circle', { cx: 0, cy: 0, r: 12.2, fill: '#18181b', stroke: '#475569', 'stroke-width': 1.2 }, grp);
    elNS('circle', { cx: 0, cy: 0, r: 4.2, fill: '#cbd5e1', stroke: '#64748b', 'stroke-width': 0.8 }, grp);
  }

  const isVert = Math.abs(y2 - y1) > 10;
  svgHalo(g, isVert ? mx + 14.5 : mx, isVert ? my + 3 : my - 10.5, showValues ? `${p.ref} ${p.val}` : p.ref, 8.6, { 'text-anchor': isVert ? 'start' : 'middle' });
}

/**
 * Mount interactive breadboard workspace inside `host`.
 * @param {HTMLElement} host
 * @param {string} netlist
 * @param {object} [opts] - { dark?: boolean, board?: 'auto'|'400'|'830'|'1660', logic?: Array, seed?: number, stepMode?: boolean }
 * @returns {{ update(netlist, nextOpts?), setDark(bool), getResult(), destroy() }}
 */
export function mountBreadboard(host, netlist = '', opts = {}) {
  if (!host) throw new Error('mountBreadboard requires a host element');

  const uid = 'bb' + Math.random().toString(36).slice(2, 8);
  const state = {
    netlist: netlist || '',
    logic: Array.isArray(opts.logic) ? opts.logic : null,
    board: opts.board || 'auto',
    dark: !!opts.dark,
    seed: Number.isInteger(opts.seed) ? opts.seed : 1,
    showStrips: true,
    showValues: true,
    stepMode: !!opts.stepMode,
    stepIdx: 0,
    highlightNet: null,
    highlightStrip: null,
    highlightPartRef: null,
    pinned: false,
    res: null,
  };

  host.textContent = '';
  const styleEl = document.createElement('style');
  styleEl.textContent = STYLES;
  host.appendChild(styleEl);

  const root = document.createElement('div');
  root.className = 'bb-root' + (state.dark ? ' bb-dark' : '');
  root.tabIndex = -1;
  host.appendChild(root);

  root.innerHTML = `
    <div class="bb-toolbar">
      <select class="bb-board-sel" aria-label="麵包板規格">
        <option value="auto">板型：自動選擇</option>
        <option value="400">400 孔半長板（30 行）</option>
        <option value="830">830 孔標準板（63 行）</option>
        <option value="1660">1660 孔雙排台（2×830）</option>
      </select>
      <button type="button" class="bb-btn-reroll">重排優化</button>
      <button type="button" class="bb-btn-step">逐步接孔提示</button>
      <button type="button" class="bb-btn-strips bb-btn-active">銅片</button>
      <button type="button" class="bb-btn-vals bb-btn-active">數值</button>
      <span class="bb-spacer"></span>
      <button type="button" class="bb-btn-export">匯出 SVG</button>
    </div>
    <div class="bb-lvs bb-lvs-ok"></div>
    <div class="bb-warn-bar" style="display:none"></div>
    <div class="bb-step-bar" style="display:none">
      <button type="button" class="bb-step-prev">← 上一步</button>
      <span class="bb-pill bb-step-badge">0 / 0</span>
      <button type="button" class="bb-step-next bb-btn-primary">下一步 →</button>
      <div class="bb-step-body">
        <div class="bb-step-title"></div>
        <div class="bb-pin-chips"></div>
        <div class="bb-step-hint"></div>
      </div>
      <button type="button" class="bb-step-all">顯示全部</button>
    </div>
    <div class="bb-body">
      <div class="bb-board-card">
        <div class="bb-board-head">
          <div class="bb-board-title"></div>
          <div class="bb-legend"></div>
        </div>
        <div class="bb-too-small" style="display:none"></div>
        <svg class="bb-svg" xmlns="http://www.w3.org/2000/svg"></svg>
      </div>
      <div class="bb-side">
        <div class="bb-side-card">
          <div class="bb-side-head"><span>接孔檢視器</span><span class="bb-pill bb-pin-hint">點擊可鎖定</span></div>
          <div class="bb-detail"><span class="bb-muted">滑鼠移過元件、跳線或孔位，或開啟「逐步接孔提示」，即時查看每支腳該插在哪一孔。</span></div>
        </div>
        <div class="bb-side-card">
          <div class="bb-side-head"><span>元件與儀器清單</span><span class="bb-pill bb-bom-cnt">0 項</span></div>
          <div class="bb-bom"></div>
        </div>
      </div>
    </div>
  `;

  const q = sel => root.querySelector(sel);
  const boardSel = q('.bb-board-sel');
  const btnReroll = q('.bb-btn-reroll');
  const btnStep = q('.bb-btn-step');
  const btnStrips = q('.bb-btn-strips');
  const btnVals = q('.bb-btn-vals');
  const btnExport = q('.bb-btn-export');
  const lvsEl = q('.bb-lvs');
  const warnEl = q('.bb-warn-bar');
  const stepBar = q('.bb-step-bar');
  const stepPrev = q('.bb-step-prev');
  const stepNext = q('.bb-step-next');
  const stepAll = q('.bb-step-all');
  const stepBadge = q('.bb-step-badge');
  const stepTitle = q('.bb-step-title');
  const stepChips = q('.bb-pin-chips');
  const stepHint = q('.bb-step-hint');
  const boardTitle = q('.bb-board-title');
  const netLegend = q('.bb-legend');
  const tooSmallBox = q('.bb-too-small');
  const svg = q('.bb-svg');
  const detailBox = q('.bb-detail');
  const pinHint = q('.bb-pin-hint');
  const bomCnt = q('.bb-bom-cnt');
  const bomList = q('.bb-bom');

  boardSel.value = state.board;

  function clearHighlight() {
    state.pinned = false;
    state.highlightNet = null;
    state.highlightStrip = null;
    state.highlightPartRef = null;
    pinHint.textContent = '點擊可鎖定';
  }

  function recompute() {
    clearHighlight();
    state.res = layoutBreadboard(state.netlist, { board: state.board, seed: state.seed, logic: state.logic });
    state.stepIdx = 0;
    renderAll();
  }

  function renderAll() {
    const res = state.res;
    if (!res) return;
    renderHeaderAndSide(res);
    renderSvg(res);
  }

  function renderHeaderAndSide(res) {
    boardTitle.textContent = res.geom.spec.label;
    btnStep.classList.toggle('bb-btn-primary', state.stepMode);
    btnStrips.classList.toggle('bb-btn-active', state.showStrips);
    btnVals.classList.toggle('bb-btn-active', state.showValues);

    if (res.empty) {
      lvsEl.className = 'bb-lvs bb-lvs-warn';
      lvsEl.textContent = '目前沒有可轉換的電路元件。';
    } else if (res.tooSmall) {
      lvsEl.className = 'bb-lvs bb-lvs-warn';
      lvsEl.innerHTML = `板型空間不足：此電路建議使用 <b>${escHtml(res.recommendedBoard)} 孔板</b>（目前手動選擇 ${escHtml(res.geom.spec.id)} 孔板，已暫停繪製避免錯接）`;
    } else if (res.lvs.ok) {
      const shared = Math.max(0, res.placed.reduce((s, p) => s + p.pinHoles.length, 0) - res.stripMap.size);
      lvsEl.className = 'bb-lvs bb-lvs-ok';
      lvsEl.innerHTML = `✓ 嚴格 LVS 驗證通過：0 開路 / 0 短路 / 0 撞孔 / 0 缺探棒`
        + ` <span class="bb-pill">${escHtml(res.geom.spec.id)} 孔板</span>`
        + ` <span class="bb-pill">元件 ${res.placed.length} 顆</span>`
        + ` <span class="bb-pill">儀器 ${res.benchInstruments.length} 台</span>`
        + ` <span class="bb-pill">跳線 ${res.routedWires.length} 條</span>`
        + ` <span class="bb-pill">同排直連省 ${shared} 線</span>`;
    } else {
      lvsEl.className = 'bb-lvs bb-lvs-err';
      lvsEl.textContent = `⚠ LVS 異常：開路 ${res.lvs.opens} / 短路 ${res.lvs.shorts} / 撞孔 ${res.lvs.holeCollisions} — 請按「重排優化」或換較大板型`;
    }

    const msgs = [
      ...(res.warnings || []).map(w => `<div>⚠ ${escHtml(w)}</div>`),
      ...(res.infos || []).map(m => `<div class="bb-warn-info">ℹ ${escHtml(m)}</div>`),
    ];
    warnEl.style.display = msgs.length ? 'flex' : 'none';
    warnEl.innerHTML = msgs.join('');

    // Step bar with pin-hole chips!
    const showStep = state.stepMode && !res.tooSmall && !res.empty && res.steps.length > 0;
    stepBar.style.display = showStep ? 'flex' : 'none';
    if (showStep) {
      state.stepIdx = Math.max(0, Math.min(res.steps.length - 1, state.stepIdx));
      const st = res.steps[state.stepIdx];
      stepBadge.textContent = `${state.stepIdx + 1} / ${res.steps.length}`;
      stepTitle.textContent = `第 ${state.stepIdx + 1} 步：${st.title}`;
      stepChips.innerHTML = st.pins.map(x => `<span class="bb-pin-chip">${escHtml(x.label)} → <code>${escHtml(x.hole)}</code></span>`).join('');
      stepHint.textContent = st.hint || '';
    }

    // Net legend
    netLegend.textContent = '';
    for (const n of res.meta.nets) {
      const sp = document.createElement('span');
      sp.className = 'bb-leg-item' + (state.highlightNet === n ? ' bb-hi' : '');
      const sw = document.createElement('span');
      sw.className = 'bb-swatch';
      sw.style.background = res.meta.colors[n] || '#64748b';
      sp.appendChild(sw);
      sp.appendChild(document.createTextNode(n === '0' ? 'GND' : n));
      sp.addEventListener('click', () => {
        state.highlightNet = state.highlightNet === n ? null : n;
        state.highlightStrip = null;
        state.highlightPartRef = null;
        state.pinned = !!state.highlightNet;
        pinHint.textContent = state.pinned ? '已鎖定（點空白解除）' : '點擊可鎖定';
        renderAll();
      });
      netLegend.appendChild(sp);
    }

    // BOM list
    const total = res.placed.length + res.benchInstruments.length;
    bomCnt.textContent = `${total} 項`;
    bomList.textContent = '';

    for (const pl of res.placed) {
      const p = pl.part;
      const div = document.createElement('div');
      div.className = 'bb-bom-item' + (state.highlightPartRef === p.ref ? ' bb-hi' : '');
      let bandsHtml = '';
      if (p.pkg === 'RES_AXIAL') {
        const bs = resistorBands(p.val);
        bandsHtml = `<span class="bb-bands">${bs.map(b => `<span class="bb-band" style="background:${b.hex}"></span>`).join('')}</span>`;
      }
      const holesTxt = res.tooSmall ? '需切換較大板型'
        : (IS_DIP14(p.pkg) && p.packedGates ? `第1腳 f${pl.board === 1 ? '2' : ''}${pl.col} · ${p.packedGates.length}/${p.gateCapacity} 閘` : pl.pinHoles.filter(h => !h.unusedOut).map(h => `${h.row}${h.col}`).join(' · '));
      const badge = p.autoSafety ? `${PKG_LABELS[p.pkg] || p.pkg}·${p.autoSafety}` : (IS_DEP(p.pkg) ? `${PKG_LABELS[p.pkg]}·示意` : (PKG_LABELS[p.pkg] || p.pkg));
      div.innerHTML = `<div><b class="bb-mono">${escHtml(p.ref)}</b> <span>${escHtml(p.val)}</span>${bandsHtml}<div class="bb-bom-sub">${escHtml(holesTxt)}</div></div><span class="bb-pill">${escHtml(badge)}</span>`;
      div.addEventListener('mouseenter', () => { if (!state.pinned && !res.tooSmall) { state.highlightPartRef = p.ref; renderSvg(res); } });
      div.addEventListener('mouseleave', () => { if (!state.pinned && !res.tooSmall) { state.highlightPartRef = null; renderSvg(res); } });
      div.addEventListener('click', () => {
        if (res.tooSmall) return;
        state.highlightPartRef = state.highlightPartRef === p.ref ? null : p.ref;
        state.highlightNet = null; state.highlightStrip = null;
        state.pinned = !!state.highlightPartRef;
        pinHint.textContent = state.pinned ? '已鎖定（點空白解除）' : '點擊可鎖定';
        showPartDetail(pl, res);
        renderAll();
      });
      bomList.appendChild(div);
    }

    for (const bi of res.benchInstruments) {
      const p = bi.part;
      const div = document.createElement('div');
      div.className = 'bb-bom-item' + (state.highlightPartRef === p.ref ? ' bb-hi' : '');
      const hTxt = res.tooSmall ? '需切換較大板型' : bi.probes.map(pr => pr.hole && `${pr.hole.row}${pr.hole.col}`).filter(Boolean).join(' · ');
      div.innerHTML = `<div><b class="bb-mono">${escHtml(p.ref)}</b> <span>${escHtml(p.val)}</span><div class="bb-bom-sub">${escHtml(hTxt)}</div></div><span class="bb-pill">${escHtml(PKG_LABELS[p.pkg] || p.pkg)}</span>`;
      div.addEventListener('mouseenter', () => { if (!state.pinned && !res.tooSmall) { state.highlightPartRef = p.ref; renderSvg(res); } });
      div.addEventListener('mouseleave', () => { if (!state.pinned && !res.tooSmall) { state.highlightPartRef = null; renderSvg(res); } });
      div.addEventListener('click', () => {
        if (res.tooSmall) return;
        state.highlightPartRef = state.highlightPartRef === p.ref ? null : p.ref;
        state.highlightNet = null; state.highlightStrip = null;
        state.pinned = !!state.highlightPartRef;
        pinHint.textContent = state.pinned ? '已鎖定（點空白解除）' : '點擊可鎖定';
        showBenchDetail(bi);
        renderAll();
      });
      bomList.appendChild(div);
    }
  }

  function showPartDetail(pl, res) {
    const p = pl.part;
    if (IS_DIP14(p.pkg) && Array.isArray(p.packedGates) && p.packedGates.length) {
      const gateLines = res.steps.filter(s => s.id === p.ref && (s.kind === 'gate' || s.kind === 'unused_gnd'))
        .map(s => `<div><b>${escHtml(s.title)}</b>：${s.pins.map(x => `${escHtml(x.label)}→<span class="bb-mono">${escHtml(x.hole)}</span>`).join('、')}</div>`).join('');
      const pwr = pl.pinHoles.filter(h => h.dipPin === 14 || h.dipPin === 7)
        .map(h => `Pin ${h.dipPin}→<span class="bb-mono">${escHtml(h.row + h.col)}</span>`).join(' · ');
      detailBox.innerHTML = `<b>${escHtml(p.ref)}</b> — ${escHtml(p.val)} <span class="bb-muted">(${p.packedGates.length}/${p.gateCapacity} 閘 · ${pwr})</span>${gateLines}`;
      return;
    }
    const step = res.steps.find(s => s.kind === 'part' && s.id === p.ref);
    const pinsHtml = step
      ? step.pins.map(x => `${escHtml(x.label)} → <span class="bb-mono">${escHtml(x.hole)}</span> (${escHtml(x.net)})`).join('<br>')
      : pl.pinHoles.map(ph => `${escHtml(ph.name)} → <span class="bb-mono">${escHtml(ph.row + ph.col)}</span> (${escHtml(ph.net)})`).join('<br>');
    const hintHtml = step && step.hint ? `<br><span class="bb-muted">${escHtml(step.hint)}</span>` : '';
    detailBox.innerHTML = `<b>${escHtml(p.ref)}</b> — ${escHtml(p.val)} <span class="bb-muted">(${escHtml(PKG_LABELS[p.pkg] || p.pkg)})</span>${hintHtml}<br>${pinsHtml}`;
  }

  function showBenchDetail(bi) {
    const p = bi.part;
    const lines = bi.probes.map(pr => `${escHtml(pr.pin.name)} (${escHtml(pr.pin.net)}) → <span class="bb-mono">${escHtml(pr.hole ? pr.hole.row + pr.hole.col : '—')}</span>`).join('<br>');
    detailBox.innerHTML = `<b>${escHtml(p.ref)}</b> — ${escHtml(p.val)} <span class="bb-muted">(${escHtml(PKG_LABELS[p.pkg] || p.pkg)})</span><br>${lines}`;
  }

  function renderSvg(res) {
    const geom = res.geom;
    const spec = geom.spec;
    if (res.tooSmall || res.empty) {
      svg.style.display = 'none';
      svg.textContent = '';
      tooSmallBox.style.display = 'flex';
      if (res.empty) {
        tooSmallBox.innerHTML = '<h3>畫布尚無電路元件</h3><p>請先在電路圖上放入元件並接好導線，再點擊轉換成麵包板。</p>';
      } else {
        const rec = res.recommendedBoard || '1660';
        tooSmallBox.innerHTML = `<h3>⚠ 此電路裝不下 ${escHtml(spec.id)} 孔麵包板</h3>`
          + `<p>目前電路含 <b>${res.placed.length} 顆</b>板載元件，在 ${escHtml(spec.id)} 孔板上會撞孔或短路，已停止繪製。<br>建議切換至 <b>${escHtml(rec)} 孔板</b>。</p>`
          + `<div style="display:flex;gap:8px"><button type="button" class="bb-btn-primary bb-switch-rec">切換至 ${escHtml(rec)} 孔板</button><button type="button" class="bb-switch-auto">切回自動選擇</button></div>`;
        tooSmallBox.querySelector('.bb-switch-rec').addEventListener('click', () => { state.board = rec; boardSel.value = rec; recompute(); });
        tooSmallBox.querySelector('.bb-switch-auto').addEventListener('click', () => { state.board = 'auto'; boardSel.value = 'auto'; recompute(); });
      }
      return;
    }

    tooSmallBox.style.display = 'none';
    svg.style.display = 'block';
    svg.setAttribute('viewBox', `0 0 ${spec.vbW} ${spec.vbH}`);
    svg.textContent = '';

    const defs = elNS('defs', {}, svg);
    const flt = elNS('filter', { id: `${uid}-sh`, x: '-20%', y: '-20%', width: '140%', height: '140%' }, defs);
    elNS('feDropShadow', { dx: 0, dy: 2.2, stdDeviation: 2.2, 'flood-color': '#000', 'flood-opacity': 0.28 }, flt);

    // Top bench tray
    elNS('rect', { x: 14, y: 4, width: 1152, height: 86, rx: 12, fill: 'rgba(148,163,184,0.10)', stroke: 'rgba(148,163,184,0.28)', 'stroke-dasharray': '4 3', 'data-bg': '1' }, svg);
    elNS('text', { x: 24, y: 19, fill: '#64748b', 'font-size': 9.2, 'font-weight': 800 }, svg).textContent = 'LAB BENCH 實驗儀器座（電源 / 訊號源 / 電表 / 示波器）';

    const xLeft = spec.id === '400' ? 128 : 14;
    const xRight = spec.id === '400' ? 1052 : 1166;
    const bWidth = xRight - xLeft;
    const validRailCols = geom.railCols();

    for (let b = 0; b < spec.boards; b++) {
      const sfx = b === 0 ? '' : '2';
      const yb = geom.Y0 + b * geom.BOARD_STEP;
      elNS('rect', { x: xLeft, y: yb + 10, width: bWidth, height: 364, rx: 14, fill: '#f4f0e6', stroke: '#cbc2ae', 'stroke-width': 2, 'data-bg': '1' }, svg);
      elNS('rect', { x: xLeft + 6, y: yb + 16, width: bWidth - 12, height: 352, rx: 10, fill: '#faf7f0', stroke: '#e5decb', 'stroke-width': 1, 'data-bg': '1' }, svg);

      const railDefs = [
        { key: 'T' + sfx + '-', lineY: yb + 23, txtY: yb + 37 },
        { key: 'T' + sfx + '+', lineY: yb + 63, txtY: yb + 56 },
        { key: 'B' + sfx + '+', lineY: yb + 317, txtY: yb + 332 },
        { key: 'B' + sfx + '-', lineY: yb + 357, txtY: yb + 350 },
      ];
      for (const rd of railDefs) {
        const col = res.meta.railColorMap[rd.key] || '#64748b';
        const lbl = res.meta.railLabelMap[rd.key] || (rd.key.endsWith('-') ? 'GND' : '+');
        const isNegV = lbl.startsWith('−');
        const lAttrs = { x1: xLeft + 44, y1: rd.lineY, x2: xRight - 44, y2: rd.lineY, stroke: col, 'stroke-width': isNegV ? 2.6 : 2.2, opacity: 0.84 };
        if (isNegV) lAttrs['stroke-dasharray'] = '8 3';
        elNS('line', lAttrs, svg);
        for (const x of [xLeft + 26, xRight - 26]) svgTxt(svg, x, rd.txtY, lbl, col, lbl.length >= 4 ? 7.6 : 8.6, { 'font-weight': 900 });
      }

      elNS('rect', { x: xLeft + 24, y: yb + 179, width: bWidth - 48, height: 22, rx: 4, fill: '#e6dfd0', stroke: '#d2c9b6', 'stroke-width': 1, 'data-bg': '1' }, svg);
      for (const r of [...ROWS_TOP, ...ROWS_BOT]) {
        const rn = r + sfx;
        for (const x of [xLeft + 28, xRight - 28]) svgTxt(svg, x, geom.rowY[rn] + 4, rn, '#7c7566', 10, { 'font-weight': 700 });
      }
      for (let c = 1; c <= spec.cols; c++) {
        if (c === 1 || c % 5 === 0) {
          for (const y of [yb + 80, yb + 305]) svgTxt(svg, geom.colX(c), y, String(c), '#7c7566', 9.2, { 'font-weight': 700 });
        }
      }
    }

    // Internal metal strips
    const gStrips = elNS('g', {}, svg);
    if (state.showStrips) {
      for (let b = 0; b < spec.boards; b++) {
        const sfx = b === 0 ? '' : '2';
        for (const r of ['T' + sfx + '-', 'T' + sfx + '+', 'B' + sfx + '+', 'B' + sfx + '-']) {
          const rNet = res.meta.railNetMap[r] || null;
          if (!rNet) continue;
          const isHi = state.highlightNet === rNet || state.highlightStrip === r;
          elNS('rect', {
            x: geom.colX(validRailCols[0]) - 6, y: geom.rowY[r] - 5,
            width: geom.colX(validRailCols[validRailCols.length - 1]) - geom.colX(validRailCols[0]) + 12, height: 10, rx: 4,
            fill: res.meta.colors[rNet] || '#999', opacity: isHi ? 0.34 : 0.08,
          }, gStrips);
        }
      }
      for (const [st, info] of res.stripMap.entries()) {
        const sfx = info.board === 1 ? '2' : '';
        const isNc = String(info.net).startsWith('NC:');
        const isHi = state.highlightNet === info.net || state.highlightStrip === st;
        elNS('rect', {
          x: geom.colX(info.col) - 5.5,
          y: info.side === 'U' ? geom.rowY['a' + sfx] - 6 : geom.rowY['f' + sfx] - 6,
          width: 11, height: (geom.rowY['e' + sfx] - geom.rowY['a' + sfx]) + 12, rx: 4,
          fill: isNc ? '#94a3b8' : (res.meta.colors[info.net] || '#0f766e'),
          opacity: isHi ? 0.36 : (isNc ? 0.08 : 0.14),
          stroke: isHi ? (isNc ? '#64748b' : (res.meta.colors[info.net] || '#0f766e')) : 'none', 'stroke-width': isHi ? 1.5 : 0,
        }, gStrips);
      }
    }

    // Holes
    const gHoles = elNS('g', {}, svg);
    const drawHole = (row, col) => {
      const x = geom.colX(col), y = geom.rowY[row];
      const st = geom.holeToStrip(row, col);
      const info = res.stripMap.get(st);
      const hNet = info ? info.net : (res.meta.railNetMap[row] || null);
      const isHi = (state.highlightNet && hNet === state.highlightNet) || state.highlightStrip === st;
      const hole = elNS('rect', {
        x: x - 3.2, y: y - 3.2, width: 6.4, height: 6.4, rx: 1.3,
        fill: isHi ? '#111827' : '#2f2d28',
        stroke: isHi ? (res.meta.colors[hNet] || '#14b8a6') : '#b8b09c',
        'stroke-width': isHi ? 1.4 : 0.7, style: 'cursor:pointer',
      }, gHoles);
      const inspect = () => {
        state.highlightStrip = st; state.highlightNet = hNet; state.highlightPartRef = null;
        detailBox.innerHTML = `<b>孔位 <span class="bb-mono">${escHtml(row + col)}</span></b><br>內部導通排：<span class="bb-mono">${escHtml(st)}</span>`
          + (hNet ? (hNet.startsWith('NC:') ? '<br><span class="bb-muted">空接保留排（IC 未使用腳，勿插其他元件）</span>' : `<br>電氣節點：<b>${escHtml(hNet === '0' ? 'GND (0)' : hNet)}</b>`) : '<br><span class="bb-muted">空排</span>');
        renderSvg(res);
      };
      hole.addEventListener('mouseenter', () => { if (!state.pinned) inspect(); });
      hole.addEventListener('click', e => { e.stopPropagation(); state.pinned = true; pinHint.textContent = '已鎖定（點空白解除）'; inspect(); });
    };
    for (let b = 0; b < spec.boards; b++) {
      const sfx = b === 0 ? '' : '2';
      for (const r of ['T' + sfx + '-', 'T' + sfx + '+', 'B' + sfx + '+', 'B' + sfx + '-']) for (const c of validRailCols) drawHole(r, c);
      for (const r of [...ROWS_TOP, ...ROWS_BOT]) for (let c = 1; c <= spec.cols; c++) drawHole(r + sfx, c);
    }

    const visibleIds = new Set();
    let activeStep = null;
    if (state.stepMode && res.steps.length) {
      for (let i = 0; i <= state.stepIdx && i < res.steps.length; i++) visibleIds.add(res.steps[i].id);
      activeStep = res.steps[state.stepIdx] || null;
    }

    // Routed wires
    const gWires = elNS('g', {}, svg);
    for (const w of res.routedWires) {
      const dim = (state.stepMode && !visibleIds.has(w.id)) || (state.highlightNet && state.highlightNet !== w.net);
      const isHi = state.highlightNet === w.net || (activeStep && activeStep.id === w.id);
      const g = elNS('g', { class: `bb-wire${dim ? ' bb-dimmed' : ''}` }, gWires);
      const pts = w.path.map(pt => ({ x: geom.colX(pt.x), y: geom.gyToY[pt.y] }));
      const dStr = roundedOrthoPath(pts, 5.5);
      elNS('path', { d: dStr, fill: 'none', stroke: 'rgba(0,0,0,0.34)', 'stroke-width': isHi ? 6.0 : 4.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g);
      elNS('path', { d: dStr, fill: 'none', stroke: w.color, 'stroke-width': isHi ? 4.2 : 3.0, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g);
      elNS('path', { d: dStr, fill: 'none', stroke: 'rgba(255,255,255,0.34)', 'stroke-width': 0.9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g);
      for (const end of [w.from, w.to]) {
        elNS('circle', { cx: geom.colX(end.col), cy: geom.rowY[end.row], r: 2.4, fill: '#e2e8f0', stroke: '#475569', 'stroke-width': 0.8, 'data-wire-end': `${end.row}:${end.col}` }, g);
      }
      const inspectW = () => {
        state.highlightNet = w.net; state.highlightStrip = null; state.highlightPartRef = null;
        detailBox.innerHTML = `<b>跳線 <span class="bb-mono">${escHtml(w.id)}</span>（${escHtml(w.net === '0' ? 'GND' : w.net)}）</b><br>一端插 <span class="bb-mono">${escHtml(w.from.row + w.from.col)}</span>、另一端插 <span class="bb-mono">${escHtml(w.to.row + w.to.col)}</span>`;
        renderSvg(res);
      };
      g.addEventListener('mouseenter', () => { if (!state.pinned) inspectW(); });
      g.addEventListener('click', e => { e.stopPropagation(); state.pinned = true; pinHint.textContent = '已鎖定（點空白解除）'; inspectW(); });
    }

    // Components
    const gParts = elNS('g', {}, svg);
    for (const pl of res.placed) {
      const p = pl.part;
      const dim = (state.stepMode && !visibleIds.has(p.ref)) || (state.highlightPartRef && state.highlightPartRef !== p.ref);
      const g = elNS('g', { class: `bb-part${dim ? ' bb-dimmed' : ''}`, filter: `url(#${uid}-sh)` }, gParts);
      drawRealisticPart(g, pl, geom, state.showValues);
      const inspectP = () => {
        state.highlightPartRef = p.ref; state.highlightNet = null; state.highlightStrip = null;
        showPartDetail(pl, res);
        renderSvg(res);
      };
      g.addEventListener('mouseenter', () => { if (!state.pinned) inspectP(); });
      g.addEventListener('mouseleave', () => { if (!state.pinned) { state.highlightPartRef = null; renderSvg(res); } });
      g.addEventListener('click', e => { e.stopPropagation(); state.pinned = true; pinHint.textContent = '已鎖定（點空白解除）'; inspectP(); });
    }

    // Bench instruments
    const gBench = elNS('g', {}, svg);
    const nBench = res.benchInstruments.length;
    const maxTrayW = 1090;
    const slotW = nBench ? Math.min(182, maxTrayW / nBench) : 165;
    const startX = 46 + (maxTrayW - nBench * slotW) / 2;

    res.benchInstruments.forEach((bi, idx) => {
      const p = bi.part;
      const dim = (state.stepMode && !visibleIds.has(p.ref)) || (state.highlightPartRef && state.highlightPartRef !== p.ref);
      const g = elNS('g', { class: `bb-part${dim ? ' bb-dimmed' : ''}` }, gBench);
      const cx = startX + idx * slotW + slotW * 0.5;
      const bw = Math.min(164, slotW - 10), bh = 60, bx = cx - bw / 2, by = 24;

      const drawLead = (jx, jy, hole, strokeCol) => {
        if (!hole) return;
        const hx = geom.colX(hole.col), hy = geom.rowY[hole.row];
        const midY = Math.min(hy - 18, geom.Y0 + 8);
        const pathD = `M ${jx.toFixed(1)} ${jy.toFixed(1)} C ${jx.toFixed(1)} ${(midY + 12).toFixed(1)}, ${hx.toFixed(1)} ${(midY - 8).toFixed(1)}, ${hx.toFixed(1)} ${hy.toFixed(1)}`;
        elNS('path', { d: pathD, fill: 'none', stroke: 'rgba(0,0,0,0.20)', 'stroke-width': 4.0, 'stroke-linecap': 'round' }, g);
        elNS('path', { d: pathD, fill: 'none', stroke: strokeCol, 'stroke-width': 2.4, 'stroke-linecap': 'round' }, g);
        elNS('circle', { cx: hx, cy: hy, r: 3.1, fill: strokeCol, stroke: '#fff', 'stroke-width': 0.9, 'data-probe-end': `${hole.row}:${hole.col}` }, g);
      };

      if (p.pkg === 'BENCH_SCOPE') {
        const jacks = [bx + 26, bx + bw / 2, bx + bw - 26];
        const cols = ['#facc15', '#22d3ee', '#1e293b'];
        bi.probes.forEach((pr, k) => {
          const jx = bi.probes.length === 2 ? (k === 0 ? jacks[0] : jacks[2]) : jacks[k];
          const col = bi.probes.length === 2 ? (k === 0 ? cols[0] : cols[2]) : cols[k];
          drawLead(jx, by + bh, pr.hole, col);
        });
      } else if (bi.isNegSupply) {
        drawLead(bx + 28, by + bh, bi.probes[1]?.hole, '#0284c7');
        drawLead(bx + bw - 28, by + bh, bi.probes[0]?.hole, '#1e293b');
      } else {
        const plusCol = bi.is5VSupply ? '#ea580c' : (p.pkg === 'BENCH_SIGGEN' ? '#d97706' : (p.pkg === 'BENCH_ISRC' ? '#7c3aed' : '#dc2626'));
        drawLead(bx + 28, by + bh, bi.probes[0]?.hole, plusCol);
        drawLead(bx + bw - 28, by + bh, bi.probes[1]?.hole, '#1e293b');
      }

      const bodyG = elNS('g', { filter: `url(#${uid}-sh)` }, g);
      if (p.pkg === 'BENCH_SCOPE') {
        elNS('rect', { x: bx, y: by, width: bw, height: bh, rx: 8, fill: '#0f172a', stroke: '#38bdf8', 'stroke-width': 1.5 }, bodyG);
        elNS('text', { x: cx, y: by + 11.5, fill: '#38bdf8', 'font-size': 8.6, 'font-weight': 900, 'text-anchor': 'middle' }, bodyG).textContent = `${p.ref} 雙通道示波器`;
        const sx = bx + 8, sy = by + 15, sw = bw - 16, sh = 30;
        elNS('rect', { x: sx, y: sy, width: sw, height: sh, rx: 3.5, fill: '#04121c', stroke: '#1e3a5f', 'stroke-width': 0.9 }, bodyG);
        let d1 = '', d2 = '';
        for (let k = 0; k <= 32; k++) {
          const u = k / 32, px = sx + 2 + u * (sw - 4);
          d1 += (k === 0 ? 'M' : 'L') + `${px.toFixed(1)} ${(sy + sh / 2 - Math.sin(u * Math.PI * 4) * sh * 0.34).toFixed(1)} `;
          d2 += (k === 0 ? 'M' : 'L') + `${px.toFixed(1)} ${(sy + sh / 2 + Math.sin(u * Math.PI * 4 + 0.5) * sh * 0.26).toFixed(1)} `;
        }
        elNS('path', { d: d1, fill: 'none', stroke: '#facc15', 'stroke-width': 1.5 }, bodyG);
        if (bi.probes.length >= 3) elNS('path', { d: d2, fill: 'none', stroke: '#22d3ee', 'stroke-width': 1.5 }, bodyG);
      } else {
        const dmmRead = p.val === 'A' ? 'mA 電流檔(串)' : (p.val === 'R' ? 'Ω 電阻檔' : 'V 電壓檔(並)');
        const style = p.pkg === 'METER_DMM'
          ? { body: '#eab308', stroke: '#a16207', lcd: '#d9f99d', lcdTxt: '#14532d', title: `${p.ref} 三用電表`, readout: dmmRead }
          : p.pkg === 'BENCH_SIGGEN'
          ? { body: '#1e293b', stroke: '#0f172a', lcd: '#064e3b', lcdTxt: '#34d399', title: `${p.ref} 訊號產生器`, readout: p.val.slice(0, 14) }
          : p.pkg === 'BENCH_ISRC'
          ? { body: '#3b0764', stroke: '#581c87', lcd: '#1e1b4b', lcdTxt: '#c084fc', title: `${p.ref} 恆流源`, readout: p.val }
          : { body: '#334155', stroke: '#0f172a', lcd: '#0c1524', lcdTxt: bi.isNegSupply ? '#38bdf8' : (bi.is5VSupply ? '#fb923c' : '#f87171'), title: `${p.ref} 直流電源`, readout: (bi.isNegSupply ? '−' : '+') + p.val.replace(/^DC\s*/i, '') + 'V' };
        elNS('rect', { x: bx, y: by, width: bw, height: bh, rx: 8, fill: style.body, stroke: style.stroke, 'stroke-width': 1.5 }, bodyG);
        elNS('rect', { x: bx + 8, y: by + 19, width: bw - 16, height: 22, rx: 4, fill: style.lcd, stroke: 'rgba(0,0,0,0.35)', 'stroke-width': 0.9 }, bodyG);
        elNS('text', { x: cx, y: by + 13, fill: p.pkg === 'METER_DMM' ? '#1e293b' : '#e2e8f0', 'font-size': 8.6, 'font-weight': 800, 'text-anchor': 'middle' }, bodyG).textContent = style.title;
        elNS('text', { x: cx, y: by + 34, fill: style.lcdTxt, 'font-size': 9.8, 'font-weight': 900, 'text-anchor': 'middle', 'font-family': 'ui-monospace,monospace' }, bodyG).textContent = style.readout;
      }

      const inspectB = () => {
        state.highlightPartRef = p.ref; state.highlightNet = null; state.highlightStrip = null;
        showBenchDetail(bi);
        renderSvg(res);
      };
      g.addEventListener('mouseenter', () => { if (!state.pinned) inspectB(); });
      g.addEventListener('mouseleave', () => { if (!state.pinned) { state.highlightPartRef = null; renderSvg(res); } });
      g.addEventListener('click', e => { e.stopPropagation(); state.pinned = true; pinHint.textContent = '已鎖定（點空白解除）'; inspectB(); });
    });

    // Pin-Hole Callout Rings & Collision-Free Labels
    const calloutStep = activeStep || (state.highlightPartRef ? res.steps.find(s => s.id === state.highlightPartRef) : null);
    if (calloutStep && calloutStep.pins.length) {
      const gCall = elNS('g', {}, svg);
      const boxes = [];
      calloutStep.pins.forEach(pin => {
        const hx = geom.colX(pin.col), hy = geom.rowY[pin.row];
        if (!isFinite(hx) || !isFinite(hy)) return;
        elNS('circle', { cx: hx, cy: hy, r: 7.2, fill: 'rgba(20,184,166,0.22)', stroke: '#0f766e', 'stroke-width': 2.2, class: 'bb-pulse' }, gCall);
        const tag = `${pin.shortLabel} ${pin.hole}`, tw = Math.max(34, tag.length * 6.0 + 10);
        const prefUp = ROWS_TOP.includes(pin.row[0]) || hy > spec.vbH - 44;
        const cands = prefUp ? [-22, -38, -54, -70, 10, 26] : [10, 26, 42, 58, -22, -38];
        const px = Math.max(16, Math.min(spec.vbW - tw - 16, hx - tw / 2));
        let py = hy + cands[0];
        for (const dy of cands) {
          const y0 = hy + dy;
          if (y0 < 8 || y0 + 14 > spec.vbH - 6) continue;
          if (!boxes.some(b => px < b.x2 + 2 && px + tw > b.x1 - 2 && y0 < b.y2 + 2 && y0 + 14 > b.y1 - 2)) { py = y0; break; }
        }
        boxes.push({ x1: px, y1: py, x2: px + tw, y2: py + 14 });
        if (Math.abs((py + 7) - hy) > 20) elNS('line', { x1: hx, y1: hy + (py < hy ? -7 : 7), x2: hx, y2: py < hy ? py + 14 : py, stroke: '#0f766e', 'stroke-width': 1.2, 'stroke-dasharray': '2 1.5' }, gCall);
        elNS('rect', { x: px, y: py, width: tw, height: 14, rx: 4, fill: '#0f766e', stroke: '#fff', 'stroke-width': 0.9 }, gCall);
        svgTxt(gCall, px + tw / 2, py + 10, tag, '#fff', 8.2, { 'font-weight': 900 });
      });
    }
  }

  // Event bindings (100% addEventListener, zero inline handlers!)
  svg.addEventListener('click', e => {
    if (e.target === svg || e.target.dataset.bg === '1') {
      clearHighlight();
      renderAll();
    }
  });
  boardSel.addEventListener('change', () => { state.board = boardSel.value; recompute(); });
  btnReroll.addEventListener('click', () => { state.seed += 1; recompute(); });
  btnStep.addEventListener('click', () => { state.stepMode = !state.stepMode; state.stepIdx = 0; renderAll(); });
  btnStrips.addEventListener('click', () => { state.showStrips = !state.showStrips; renderAll(); });
  btnVals.addEventListener('click', () => { state.showValues = !state.showValues; renderAll(); });
  stepPrev.addEventListener('click', () => { if (!state.res) return; state.stepIdx = Math.max(0, state.stepIdx - 1); renderAll(); });
  stepNext.addEventListener('click', () => { if (!state.res) return; state.stepIdx = Math.min(state.res.steps.length - 1, state.stepIdx + 1); renderAll(); });
  stepAll.addEventListener('click', () => { state.stepMode = false; renderAll(); });
  btnExport.addEventListener('click', () => {
    if (!state.res || state.res.tooSmall || state.res.empty) return;
    const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `blackcat-breadboard-${state.res.geom.spec.id}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });

  const onKey = e => {
    if (!state.stepMode || !state.res || state.res.tooSmall) return;
    if (e.key === 'ArrowRight') { state.stepIdx = Math.min(state.res.steps.length - 1, state.stepIdx + 1); renderAll(); }
    else if (e.key === 'ArrowLeft') { state.stepIdx = Math.max(0, state.stepIdx - 1); renderAll(); }
  };
  root.addEventListener('keydown', onKey);

  recompute();

  return {
    update(nextNetlist, nextOpts = {}) {
      state.netlist = nextNetlist || '';
      if ('logic' in nextOpts) state.logic = Array.isArray(nextOpts.logic) ? nextOpts.logic : null;
      if (nextOpts.board) { state.board = nextOpts.board; boardSel.value = state.board; }
      if (typeof nextOpts.dark === 'boolean') { state.dark = nextOpts.dark; root.classList.toggle('bb-dark', state.dark); }
      if (typeof nextOpts.stepMode === 'boolean') state.stepMode = nextOpts.stepMode;
      state.seed = 1;
      recompute();
    },
    setDark(bool) {
      state.dark = !!bool;
      root.classList.toggle('bb-dark', state.dark);
    },
    getResult() {
      return state.res;
    },
    destroy() {
      root.removeEventListener('keydown', onKey);
      host.textContent = '';
    },
  };
}
