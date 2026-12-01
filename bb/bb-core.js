/**
 * bb-core.js — Pure-JS Breadboard Layout, Routing, Strict LVS & Step-Hint Engine
 * Zero DOM / Zero external dependencies / ES Module
 * Compatible with blackcatspice.html ideal netlists & FPGA opts.logic arrays.
 */

export const BOARD_SPECS = {
  '400':  { id: '400',  boards: 1, cols: 30, pitch: 28.0, ox: 184, vbW: 1180, vbH: 486, label: '400 孔半長麵包板（30 行）' },
  '830':  { id: '830',  boards: 1, cols: 63, pitch: 16.8, ox: 66,  vbW: 1180, vbH: 486, label: '830 孔標準麵包板（63 行）' },
  '1660': { id: '1660', boards: 2, cols: 63, pitch: 16.8, ox: 66,  vbW: 1180, vbH: 874, label: '1660 孔雙排麵包板（2×830 孔）' },
};

export const PKG_LABELS = {
  RES_AXIAL: '色碼電阻', CAP_CER: '陶瓷電容', CAP_MYLAR: '麥拉電容', CAP_ELEC: '電解電容',
  IND_AXIAL: '色碼電感', DIODE_DO41: '矽二極體', LED_5MM: '5mm LED', SWITCH_TACT: '輕觸開關',
  POT_TRIM: '可變電阻', BUZZER_PIEZO: '壓電蜂鳴器', TO92_NPN: 'NPN 電晶體', TO92_PNP: 'PNP 電晶體',
  TO220_MOSFET: 'MOSFET', DIP8_LM741: 'LM741 運算放大器',
  DEP_VCVS: '受控源 VCVS', DEP_VCCS: '受控源 VCCS', DEP_CCVS: '受控源 CCVS', DEP_CCCS: '受控源 CCCS',
  DIP_SW_IN: '撥碼輸入開關', LED_OUT: '邏輯輸出 LED',
  IC_NOT: '74HC04 (NOT)', IC_AND: '74HC08 (AND)', IC_NAND: '74HC00 (NAND)',
  IC_OR: '74HC32 (OR)', IC_NOR: '74HC02 (NOR)', IC_XOR: '74HC86 (XOR)',
  BENCH_PSU: '直流電源', BENCH_SIGGEN: '訊號產生器', BENCH_ISRC: '恆流源',
  METER_DMM: '三用電表', BENCH_SCOPE: '雙通道示波器',
};

const COLOR_DIGITS = [
  { name: '黑', hex: '#1c1917' }, { name: '棕', hex: '#78350f' }, { name: '紅', hex: '#dc2626' },
  { name: '橙', hex: '#ea580c' }, { name: '黃', hex: '#eab308' }, { name: '綠', hex: '#16a34a' },
  { name: '藍', hex: '#2563eb' }, { name: '紫', hex: '#7c3aed' }, { name: '灰', hex: '#64748b' },
  { name: '白', hex: '#f8fafc' },
];
const COLOR_GOLD = { name: '金', hex: '#d4af37' };
const COLOR_SILVER = { name: '銀', hex: '#cbd5e1' };
const ROWS_TOP = ['a', 'b', 'c', 'd', 'e'];
const ROWS_BOT = ['f', 'g', 'h', 'i', 'j'];
const SIG_COLORS = [
  '#eab308', '#16a34a', '#2563eb', '#f97316', '#9333ea', '#0891b2',
  '#db2777', '#65a30d', '#4f46e5', '#d97706', '#0d9488', '#e11d48',
  '#84cc16', '#06b6d4', '#a855f7',
];

export const IS_BENCH = pkg => ['BENCH_PSU', 'BENCH_SIGGEN', 'BENCH_ISRC', 'METER_DMM', 'BENCH_SCOPE'].includes(pkg);
export const IS_DIP14 = pkg => ['IC_NOT', 'IC_AND', 'IC_NAND', 'IC_OR', 'IC_NOR', 'IC_XOR'].includes(pkg);
export const IS_DEP = pkg => ['DEP_VCVS', 'DEP_VCCS', 'DEP_CCVS', 'DEP_CCCS'].includes(pkg);
const IS_3PIN = pkg => ['TO92_NPN', 'TO92_PNP', 'TO220_MOSFET', 'POT_TRIM'].includes(pkg);
const IS_SW = pkg => pkg === 'SWITCH_TACT' || pkg === 'DIP_SW_IN';
const IS_CENTER_IC = pkg => IS_DIP14(pkg) || pkg === 'DIP8_LM741' || IS_DEP(pkg);
const IS_BOARD1_PREF = p => IS_DIP14(p.pkg) || IS_SW(p.pkg) && p.pkg === 'DIP_SW_IN' || p.pkg === 'LED_OUT' || !!p.digitalBoard;

export function parseEng(str) {
  const m = String(str || '').trim().match(/^([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s*(meg|t|g|m|k|u|µ|n|p|f)?/i);
  if (!m) return NaN;
  const v = parseFloat(m[1]);
  const s = (m[2] || '').toLowerCase();
  const mul = { f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, m: 1e-3, k: 1e3, meg: 1e6, g: 1e9, t: 1e12 }[s] || 1;
  return v * mul;
}

export function resistorBands(valStr) {
  let ohms = parseEng(valStr);
  if (!isFinite(ohms) || ohms <= 0) ohms = 1000;
  let exp = Math.floor(Math.log10(ohms)) - 1;
  let sig = Math.round(ohms / Math.pow(10, exp));
  if (sig >= 100) { sig = Math.round(sig / 10); exp += 1; }
  if (sig < 10) { sig *= 10; exp -= 1; }
  const d1 = Math.min(9, Math.max(0, Math.floor(sig / 10)));
  const d2 = Math.min(9, Math.max(0, sig % 10));
  const multBand = exp === -1 ? COLOR_GOLD : exp === -2 ? COLOR_SILVER : COLOR_DIGITS[Math.min(9, Math.max(0, exp))];
  return [COLOR_DIGITS[d1], COLOR_DIGITS[d2], multBand, COLOR_GOLD];
}

export function ceramicCode(valStr) {
  const f = parseEng(valStr);
  if (!isFinite(f) || f <= 0) return '104';
  const pf = Math.round(f * 1e12);
  if (pf < 100) return String(pf);
  const s = String(pf);
  return s.slice(0, 2) + String(s.length - 2);
}

function normNet(n) {
  if (n == null) return '0';
  const s = String(n).trim();
  return (!s || /^(0|gnd)$/i.test(s)) ? '0' : s;
}

// Compact real DIP-14 pinouts: [inPins..., outPin]
const QUAD_STD = [[1, 2, 3], [4, 5, 6], [9, 10, 8], [12, 13, 11]];
const QUAD_NOR = [[2, 3, 1], [5, 6, 4], [8, 9, 10], [11, 12, 13]];
const HEX_NOT = [[1, 2], [3, 4], [5, 6], [9, 8], [11, 10], [13, 12]];

const GATE_MAP = {
  NOT:  { pkg: 'IC_NOT',  chip: '74HC04', slots: HEX_NOT },
  AND:  { pkg: 'IC_AND',  chip: '74HC08', slots: QUAD_STD },
  NAND: { pkg: 'IC_NAND', chip: '74HC00', slots: QUAD_STD },
  OR:   { pkg: 'IC_OR',   chip: '74HC32', slots: QUAD_STD },
  NOR:  { pkg: 'IC_NOR',  chip: '74HC02', slots: QUAD_NOR },
  XOR:  { pkg: 'IC_XOR',  chip: '74HC86', slots: QUAD_STD },
};

const dip14Pos = pin => pin <= 7 ? { rowPref: 'f', colOff: pin - 1 } : { rowPref: 'e', colOff: 14 - pin };
const dip8Pos = pin => pin <= 4 ? { rowPref: 'f', colOff: pin - 1 } : { rowPref: 'e', colOff: 8 - pin };
const IS_NC = n => typeof n === 'string' && n.startsWith('NC:');
const slotIns = sl => sl.length === 2 ? [{ lbl: 'A', pin: sl[0] }] : [{ lbl: 'A', pin: sl[0] }, { lbl: 'B', pin: sl[1] }];
const slotOut = sl => ({ lbl: 'Y', pin: sl[sl.length - 1] });

function makeGatePart(ref, gm, inNets, outNet) {
  const info = GATE_MAP[gm], s0 = info.slots[0], outP = slotOut(s0);
  const pins = [
    ...slotIns(s0).map((p, i) => ({ name: `${p.pin} (1${p.lbl})`, dipPin: p.pin, ...dip14Pos(p.pin), net: normNet(inNets[i]) })),
    { name: `${outP.pin} (1Y)`, dipPin: outP.pin, ...dip14Pos(outP.pin), net: normNet(outNet) },
    { name: '7 (GND)', dipPin: 7, ...dip14Pos(7), net: '0' },
  ];
  return { ref, type: gm, pkg: info.pkg, val: info.chip, gateName: gm, digitalBoard: true, gateSpec: { ref, gateType: gm, inNets: inNets.map(normNet), outNet: normNet(outNet) }, pins };
}

function packLogicGates(rawParts) {
  const buckets = new Map(), out = [], packNotes = [];
  for (const p of rawParts) {
    const gm = p.gateSpec && GATE_MAP[p.gateSpec.gateType] ? p.gateSpec.gateType : null;
    if (gm) {
      if (!buckets.has(gm)) { const list = []; buckets.set(gm, list); out.push({ __gb: gm, list }); }
      buckets.get(gm).push(p.gateSpec);
    } else out.push(p);
  }
  const finalParts = [];
  for (const item of out) {
    if (!item.__gb) { finalParts.push(item); continue; }
    const gm = item.__gb, info = GATE_MAP[gm], cap = info.slots.length, specs = item.list;
    for (let start = 0; start < specs.length; start += cap) {
      const chunk = specs.slice(start, start + cap);
      const chipRef = chunk.length === 1 ? chunk[0].ref : (chunk.length === 2 ? `${chunk[0].ref}+${chunk[1].ref}` : `${chunk[0].ref}~${chunk[chunk.length - 1].ref}`);
      const pins = [], packedGates = [], unusedPins = [];
      chunk.forEach((gs, gi) => {
        const sl = info.slots[gi], sIdx = gi + 1, gp = [];
        slotIns(sl).forEach((ip, ii) => {
          const o = { name: `${ip.pin} (${gs.ref}.${ip.lbl})`, dipPin: ip.pin, ...dip14Pos(ip.pin), net: gs.inNets[ii] || '0', gateRef: gs.ref, slotIdx: sIdx, pinRole: ip.lbl };
          pins.push(o); gp.push(o);
        });
        const op = slotOut(sl);
        const oo = { name: `${op.pin} (${gs.ref}.Y)`, dipPin: op.pin, ...dip14Pos(op.pin), net: gs.outNet, gateRef: gs.ref, slotIdx: sIdx, pinRole: 'Y' };
        pins.push(oo); gp.push(oo);
        packedGates.push({ ref: gs.ref, slotIdx: sIdx, pins: gp });
      });
      // Tie ALL unused CMOS gate inputs to GND; reserve unused outputs with unique NC:* nets so their holes & strips stay isolated!
      for (let ui = chunk.length; ui < cap; ui++) {
        const sl = info.slots[ui], sIdx = ui + 1;
        for (const ip of slotIns(sl)) {
          const u = { name: `${ip.pin} (未用${sIdx}${ip.lbl}→GND)`, dipPin: ip.pin, ...dip14Pos(ip.pin), net: '0', unusedGnd: true, slotIdx: sIdx, pinRole: `${sIdx}${ip.lbl}` };
          pins.push(u); unusedPins.push(u);
        }
        const op = slotOut(sl);
        pins.push({ name: `${op.pin} (未用${sIdx}Y·空接)`, dipPin: op.pin, ...dip14Pos(op.pin), net: `NC:${chipRef}:${op.pin}`, unusedOut: true, slotIdx: sIdx, pinRole: `${sIdx}Y` });
      }
      pins.push({ name: '7 (GND)', dipPin: 7, ...dip14Pos(7), net: '0', pinRole: 'GND' });
      finalParts.push({ ref: chipRef, type: gm, pkg: info.pkg, val: info.chip, gateName: gm, digitalBoard: true, packedGates, unusedPins, gateCapacity: cap, pins });
      if (chunk.length > 1) packNotes.push(`${chunk.map(g => g.ref).join('、')} 合併至同顆 ${info.chip}（${chunk.length}/${cap} 閘${unusedPins.length ? `，未用輸入已接地` : ''}）`);
    }
  }
  return { parts: finalParts, packNotes };
}

/**
 * Parse structured FPGA logic array:
 * [{ ref, type: 'IN'|'OUT'|'NOT'|'AND'|'NAND'|'OR'|'NOR'|'XOR', val?, pins: [{ name, net }] }]
 */
export function parseLogicItems(logicList) {
  const parts = [];
  if (!Array.isArray(logicList) || !logicList.length) return parts;

  // Auto-add a +5V bench PSU if the logic circuit has no explicit PSU
  parts.push({
    ref: 'V5', type: 'V', pkg: 'BENCH_PSU', val: 'DC 5', autoSupply: true,
    pins: [{ name: '+', net: 'V5V' }, { name: '-', net: '0' }],
  });

  for (let i = 0; i < logicList.length; i++) {
    const item = logicList[i];
    if (!item || !item.type) continue;
    const t = String(item.type).toUpperCase();
    const ref = String(item.ref || `${t}${i + 1}`).trim();
    const pins = Array.isArray(item.pins) ? item.pins : [];

    if (t === 'IN') {
      const outNet = normNet(pins[0]?.net ?? item.net ?? `N_IN_${i}`);
      const val = String(item.val ?? '0') === '1' ? 'HIGH (1)' : 'LOW (0)';
      parts.push({
        ref, type: 'IN', pkg: 'DIP_SW_IN', val, digitalBoard: true,
        pins: [{ name: 'OUT', net: outNet }, { name: 'REF', net: '0' }],
      });
    } else if (t === 'OUT') {
      const inNet = normNet(pins[0]?.net ?? item.net ?? `N_OUT_${i}`);
      parts.push({
        ref, type: 'OUT', pkg: 'LED_OUT', val: 'LOGIC', digitalBoard: true,
        pins: [{ name: 'A(+)', net: inNet }, { name: 'K(-)', net: '0' }],
      });
    } else if (GATE_MAP[t]) {
      const pinNets = pins.map(x => normNet(x?.net));
      const inNets = t === 'NOT' ? [pinNets[0] || '0'] : [pinNets[0] || '0', pinNets[1] || '0'];
      const outNet = t === 'NOT' ? (pinNets[1] || `Y_${ref}`) : (pinNets[2] || `Y_${ref}`);
      parts.push(makeGatePart(ref, t, inNets, outNet));
    }
  }
  return parts;
}

/**
 * Parse blackcatspice.html ideal netlists (and standard SPICE netlists).
 */
export function parseSpice(text) {
  const parts = [];
  if (!text || typeof text !== 'string') return parts;
  const rawLines = text.split(/\r?\n/);

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].trim();
    if (!line || line.startsWith('*') || line.startsWith('.') || line.startsWith('#')) continue;
    // Skip SPICE title line (line 0) if it doesn't look like a component
    if (i === 0 && !/^(OSC|NOT|AND|NAND|OR|NOR|XOR|IN|OUT|VR|POT|BZ|MOS|NMOS|PMOS|QP|EE|[RCLVDQXSIMGHF])\w*\s+\S+\s+\S+/i.test(line)) continue;
    const tok = line.split(/\s+/);
    if (tok.length < 3) continue;
    const ref = tok[0];
    const up = ref.toUpperCase();
    const ch = up[0];

    // Skip synthetic probe/guard elements from Thevenin/Norton helper netlists
    if (/^(RGUARD\d*|IPROBE|VSHORT)$/i.test(up)) continue;

    // 1. Oscilloscope: OSC1 ch1 [ch2] 0 SCOPE[_LPF|_HPF]
    if (/^OSC/i.test(up)) {
      const hasCh2 = tok.length >= 5 && !/scope/i.test(tok[2]);
      const modeTok = (tok[hasCh2 ? 4 : 3] || 'SCOPE').toUpperCase();
      const phaseMode = /LPF/.test(modeTok) ? 'LPF' : (/HPF/.test(modeTok) ? 'HPF' : 'STD');
      const pins = hasCh2
        ? [{ name: 'CH1(黃)', net: normNet(tok[1]) }, { name: 'CH2(青)', net: normNet(tok[2]) }, { name: 'GND', net: normNet(tok[3]) }]
        : [{ name: 'CH1(黃)', net: normNet(tok[1]) }, { name: 'GND', net: normNet(tok[2]) }];
      const valLbl = phaseMode === 'LPF' ? 'LPF -45°' : (phaseMode === 'HPF' ? 'HPF +45°' : (hasCh2 ? 'CH1+CH2' : 'CH1'));
      parts.push({ ref, type: 'OSC', pkg: 'BENCH_SCOPE', val: valLbl, phaseMode, pins });
    }
    // 2. Logic Gates (text format fallback)
    else if (/^(NAND|NOR|XOR|NOT|AND|OR)\d+/i.test(up)) {
      const gm = up.match(/^(NAND|NOR|XOR|NOT|AND|OR)/)[1];
      const inNets = gm === 'NOT' ? [tok[1]] : [tok[1], tok[2]];
      const outNet = gm === 'NOT' ? tok[2] : tok[3];
      parts.push(makeGatePart(ref, gm, inNets, outNet));
    }
    // 3. Logic Input / Output
    else if (/^IN\d+/i.test(up)) {
      parts.push({ ref, type: 'IN', pkg: 'DIP_SW_IN', val: tok[3] || 'HIGH', digitalBoard: true, pins: [{ name: 'OUT', net: normNet(tok[1]) }, { name: 'REF', net: normNet(tok[2]) }] });
    } else if (/^OUT\d+/i.test(up)) {
      parts.push({ ref, type: 'OUT', pkg: 'LED_OUT', val: 'LOGIC', digitalBoard: true, pins: [{ name: 'A(+)', net: normNet(tok[1]) }, { name: 'K(-)', net: normNet(tok[2]) }] });
    }
    // 4. Potentiometer
    else if (/^(VR|POT)/i.test(up)) {
      parts.push({ ref, type: 'POT', pkg: 'POT_TRIM', val: tok[4] || '10k', pins: [{ name: '1 (A)', net: normNet(tok[1]) }, { name: '2 (W)', net: normNet(tok[2]) }, { name: '3 (B)', net: normNet(tok[3]) }] });
    }
    // 5. Buzzer
    else if (/^BZ/i.test(up)) {
      parts.push({ ref, type: 'BZ', pkg: 'BUZZER_PIEZO', val: tok[3] || 'BUZZER', pins: [{ name: '+', net: normNet(tok[1]) }, { name: '-', net: normNet(tok[2]) }] });
    }
    // 6. MOSFET
    else if (/^(MOS|NMOS|PMOS)/i.test(up) || (ch === 'M' && tok.length >= 5 && !/^[VAR]$/i.test(tok[3]))) {
      parts.push({ ref, type: 'MOS', pkg: 'TO220_MOSFET', val: tok[4] || 'IRF540', pins: [{ name: 'G', net: normNet(tok[2]) }, { name: 'D', net: normNet(tok[1]) }, { name: 'S', net: normNet(tok[3]) }] });
    }
    // 7. Switch (blackcatspice toNetlist emits: R_S1 n1 n2 1m | 1e12)
    else if (/^R_S\w+/i.test(up) || ch === 'S') {
      const rawV = tok[3] || 'SW';
      const ohms = parseEng(rawV);
      const val = isFinite(ohms) ? (ohms < 1 ? '閉合(ON)' : '斷開(OFF)') : rawV;
      parts.push({ ref: ref.replace(/^R_/, ''), type: 'SW', pkg: 'SWITCH_TACT', val, pins: [{ name: '1', net: normNet(tok[1]) }, { name: '2', net: normNet(tok[2]) }] });
    }
    // 8. Multimeter (blackcatspice toNetlist emits: V_M1 n1 n2 DC 0 for A; R_M1 n1 n2 1e12 for V/R; or M1 a b V)
    else if (/^(V|R)_M\w+/i.test(up) || ch === 'M') {
      const mode = ch === 'M' ? (tok[3] || 'V').toUpperCase() : (ch === 'V' ? 'A' : 'V');
      parts.push({ ref: ref.replace(/^[VR]_/, ''), type: 'M', pkg: 'METER_DMM', val: mode, pins: [{ name: '紅棒(+)', net: normNet(tok[1]) }, { name: '黑棒(COM)', net: normNet(tok[2]) }] });
    }
    // 9. Dependent Sources (G, H, F, EE) AND E disambiguation (blackcatspice uses E* for BOTH Op-Amp AND VCVS!)
    else if (/^EE/i.test(up) || (ch === 'G' && tok.length >= 5)) {
      const isV = /^EE/i.test(up);
      parts.push({
        ref, type: isV ? 'VCVS' : 'VCCS', pkg: isV ? 'DEP_VCVS' : 'DEP_VCCS', val: tok[5] || (isV ? '2' : '2m'),
        pins: [
          { name: '1 (C+)', dipPin: 1, rowPref: 'f', colOff: 0, net: normNet(tok[3]) },
          { name: '2 (C-)', dipPin: 2, rowPref: 'f', colOff: 1, net: normNet(tok[4]) },
          { name: '7 (O+)', dipPin: 7, rowPref: 'e', colOff: 1, net: normNet(tok[1]) },
          { name: '6 (O-)', dipPin: 6, rowPref: 'e', colOff: 2, net: normNet(tok[2]) },
        ],
      });
    } else if ((ch === 'H' || ch === 'F') && tok.length >= 4) {
      const isV = ch === 'H';
      const ctrlSrc = tok[3] || 'V1';
      const gain = tok[4] || (isV ? '100' : '2');
      parts.push({
        ref, type: isV ? 'CCVS' : 'CCCS', pkg: isV ? 'DEP_CCVS' : 'DEP_CCCS', val: `${gain} (${ctrlSrc})`, ctrlSrc,
        pins: [
          { name: '7 (O+)', dipPin: 7, rowPref: 'e', colOff: 1, net: normNet(tok[1]) },
          { name: '6 (O-)', dipPin: 6, rowPref: 'e', colOff: 2, net: normNet(tok[2]) },
        ],
      });
    } else if (ch === 'X' || (ch === 'E' && tok.length >= 6)) {
      if (ch === 'E') {
        // Distinguish blackcatspice Ideal Op-Amp (E1 out 0 in+ in- 1e6) vs VCVS (E1 out+ out- c+ c- 2)
        const outMinus = normNet(tok[2]);
        const gainNum = Math.abs(parseEng(tok[5]));
        const isOpAmp = outMinus === '0' && ((isFinite(gainNum) && gainNum >= 1e4) || /opamp|741/i.test(line));
        if (!isOpAmp) {
          parts.push({
            ref, type: 'VCVS', pkg: 'DEP_VCVS', val: tok[5] || '2',
            pins: [
              { name: '1 (C+)', dipPin: 1, rowPref: 'f', colOff: 0, net: normNet(tok[3]) },
              { name: '2 (C-)', dipPin: 2, rowPref: 'f', colOff: 1, net: normNet(tok[4]) },
              { name: '7 (O+)', dipPin: 7, rowPref: 'e', colOff: 1, net: normNet(tok[1]) },
              { name: '6 (O-)', dipPin: 6, rowPref: 'e', colOff: 2, net: outMinus },
            ],
          });
          continue;
        }
      }
      let nPlus, nMinus, nOut, nVp = null, nVm = null;
      if (ch === 'X') {
        nPlus = normNet(tok[1]); nMinus = normNet(tok[2]); nOut = normNet(tok[3]);
        if (tok.length >= 7) { nVp = normNet(tok[4]); nVm = normNet(tok[5]); }
      } else {
        nOut = normNet(tok[1]); nPlus = normNet(tok[3]); nMinus = normNet(tok[4]);
      }
      parts.push({
        ref, type: 'OP', pkg: 'DIP8_LM741', val: 'LM741', missingPowerPins: !(nVp && nVm),
        pins: [
          { name: '2 (IN-)', dipPin: 2, rowPref: 'f', colOff: 1, net: nMinus },
          { name: '3 (IN+)', dipPin: 3, rowPref: 'f', colOff: 2, net: nPlus },
          ...(nVm ? [{ name: '4 (V-)', dipPin: 4, rowPref: 'f', colOff: 3, net: nVm }] : []),
          { name: '6 (OUT)', dipPin: 6, rowPref: 'e', colOff: 2, net: nOut },
          ...(nVp ? [{ name: '7 (V+)', dipPin: 7, rowPref: 'e', colOff: 1, net: nVp }] : []),
        ],
      });
    }
    // 10. R / C / L (including Load RL1)
    else if (ch === 'R' || ch === 'C' || ch === 'L') {
      const val = tok[3] || (ch === 'R' ? '1k' : ch === 'C' ? '1u' : '1m');
      const farads = ch === 'C' ? parseEng(val) : 0;
      const isMylar = ch === 'C' && /mylar|film|224/i.test(line);
      const pkg = ch === 'R' ? 'RES_AXIAL' : (ch === 'L' ? 'IND_AXIAL' : (isMylar ? 'CAP_MYLAR' : (farads >= 1e-6 ? 'CAP_ELEC' : 'CAP_CER')));
      parts.push({
        ref, type: ch, pkg, val,
        pins: [
          { name: pkg === 'CAP_ELEC' ? '+' : '1', net: normNet(tok[1]) },
          { name: pkg === 'CAP_ELEC' ? '-' : '2', net: normNet(tok[2]) },
        ],
      });
    }
    // 11. Diode / LED
    else if (ch === 'D') {
      const rawVal = tok[3] || '1N4148';
      const val = /^DMOD$/i.test(rawVal) ? '1N4148' : rawVal;
      const isLed = /led/i.test(val) || /led/i.test(ref);
      parts.push({
        ref, type: isLed ? 'LED' : 'D', pkg: isLed ? 'LED_5MM' : 'DIODE_DO41', val,
        pins: [{ name: 'A(+)', net: normNet(tok[1]) }, { name: 'K(-)', net: normNet(tok[2]) }],
      });
    }
    // 12. BJT (NPN / PNP)
    else if (ch === 'Q') {
      const rawVal = tok[4] || (/^QP/i.test(up) ? '2N3906' : '2N2222');
      const val = /^QMOD$/i.test(rawVal) ? '2N2222' : rawVal;
      const isPnp = /^QP/i.test(up) || /pnp|3906|2907|557/i.test(val);
      parts.push({
        ref, type: isPnp ? 'PNP' : 'NPN', pkg: isPnp ? 'TO92_PNP' : 'TO92_NPN', val,
        pins: [{ name: 'E', net: normNet(tok[3]) }, { name: 'B', net: normNet(tok[2]) }, { name: 'C', net: normNet(tok[1]) }],
      });
    }
    // 13. Voltage Source / Current Source
    else if (ch === 'V') {
      const val = tok.slice(3).join(' ') || 'DC 5';
      const isSig = /sin|pulse|ac/i.test(val);
      parts.push({
        ref, type: 'V', pkg: isSig ? 'BENCH_SIGGEN' : 'BENCH_PSU', val,
        pins: [{ name: '+', net: normNet(tok[1]) }, { name: '-', net: normNet(tok[2]) }],
      });
    } else if (ch === 'I') {
      const val = tok.slice(3).join(' ') || 'DC 1m';
      parts.push({
        ref, type: 'I', pkg: 'BENCH_ISRC', val,
        pins: [{ name: 'IN(+)', net: normNet(tok[1]) }, { name: 'OUT(-)', net: normNet(tok[2]) }],
      });
    }
  }
  return parts;
}

export function makeBoardGeom(spec) {
  const Y0 = 96;
  const BOARD_STEP = 386;
  const rowY = {};
  const rowToGy = {};
  const gyToY = [];

  for (let b = 0; b < spec.boards; b++) {
    const sfx = b === 0 ? '' : '2';
    const yb = Y0 + b * BOARD_STEP;
    const baseGy = b * 16;
    const defs = [
      ['T' + sfx + '-', yb + 34], ['T' + sfx + '+', yb + 52],
      ['a' + sfx, yb + 94], ['b' + sfx, yb + 111], ['c' + sfx, yb + 128], ['d' + sfx, yb + 145], ['e' + sfx, yb + 162],
      ['TRENCH' + sfx, yb + 190],
      ['f' + sfx, yb + 218], ['g' + sfx, yb + 235], ['h' + sfx, yb + 252], ['i' + sfx, yb + 269], ['j' + sfx, yb + 286],
      ['B' + sfx + '+', yb + 328], ['B' + sfx + '-', yb + 346],
    ];
    defs.forEach(([name, y], idx) => {
      rowY[name] = y;
      rowToGy[name] = baseGy + idx;
      gyToY[baseGy + idx] = y;
    });
    if (b === 0 && spec.boards === 2) gyToY[15] = yb + 373;
  }

  const colX = col => spec.ox + (col - 1) * spec.pitch;
  const holeToStrip = (row, col) => {
    if (/^[TB]2?[+-]$/.test(row)) return row;
    const isB2 = row.endsWith('2');
    const base = row[0];
    const side = ROWS_TOP.includes(base) ? 'U' : 'L';
    return (isB2 ? side + '2_' : side) + col;
  };
  const railCols = () => {
    const arr = [];
    const maxC = spec.cols - 2;
    for (let c = 3; c <= maxC; c++) {
      if ((c - 2) % 6 === 0) continue;
      arr.push(c);
    }
    return arr;
  };
  return { spec, Y0, BOARD_STEP, rowY, rowToGy, gyToY, colX, holeToStrip, railCols, maxGy: gyToY.length - 1 };
}

function holeKey(row, col) { return `${row}:${col}`; }

function parsePsuVolts(valStr) {
  const m = String(valStr || '').match(/(?:dc\s*)?([+-]?\d*\.?\d+(?:e[+-]?\d+)?)/i);
  return m ? parseFloat(m[1]) : 5;
}

function fmtVolts(v, sign = '+') {
  const abs = Math.abs(v);
  const s = Number.isInteger(abs) ? String(abs) : abs.toFixed(1).replace(/\.0$/, '');
  return (sign === '-' ? '−' : '+') + s + 'V';
}

function classifyNets(parts, boards = 1) {
  const netSet = new Set();
  for (const p of parts) for (const pin of p.pins) if (!IS_NC(pin.net)) netSet.add(pin.net);

  let vccNet = null, vccVolts = null;
  let v5Net = null, v5Volts = null;
  let veeNet = null, veeVolts = null;

  for (const p of parts) {
    if (p.pkg !== 'BENCH_PSU') continue;
    const rawV = parsePsuVolts(p.val);
    const v = Math.abs(rawV);
    if (!isFinite(v) || v < 0.1) continue; // Ignore DC 0V short/ammeter sources as supply rails!
    if (p.pins[1].net === '0' && rawV > 0) {
      const n = p.pins[0].net;
      if (v <= 5.5 && (!v5Net || /5v|v5|vdd/i.test(n))) { v5Net = n; v5Volts = v; }
      if (!vccNet || (v > (vccVolts || 0) && /v\+|vcc|vdd/i.test(n))) { vccNet = n; vccVolts = v; }
    } else if ((p.pins[0].net === '0' && rawV > 0) || (p.pins[1].net === '0' && rawV < 0)) {
      const n = p.pins[0].net === '0' ? p.pins[1].net : p.pins[0].net;
      veeNet = n; veeVolts = v;
    }
  }
  if (!vccNet && v5Net) { vccNet = v5Net; vccVolts = v5Volts; }

  const colors = { '0': '#1f2937' };
  if (vccNet) colors[vccNet] = '#dc2626';
  if (v5Net && v5Net !== vccNet) colors[v5Net] = '#ea580c';
  if (veeNet) colors[veeNet] = '#0284c7';
  let ci = 0;
  for (const n of netSet) {
    if (!colors[n]) { colors[n] = SIG_COLORS[ci % SIG_COLORS.length]; ci++; }
  }

  const railNetMap = {};
  const railLabelMap = {};
  const railColorMap = {};
  const netToRails = new Map();

  const assignRail = (r, net, lbl, col) => {
    railNetMap[r] = net;
    railLabelMap[r] = lbl;
    railColorMap[r] = col;
    if (net) {
      if (!netToRails.has(net)) netToRails.set(net, []);
      netToRails.get(net).push(r);
    }
  };

  assignRail('T-', '0', 'GND', '#2563eb');
  assignRail('B-', '0', 'GND', '#2563eb');
  if (vccNet) assignRail('T+', vccNet, fmtVolts(vccVolts, '+'), '#dc2626');
  else assignRail('T+', null, '+', '#dc2626');

  if (veeNet) {
    assignRail('B+', veeNet, fmtVolts(veeVolts, '-'), '#0284c7');
  } else if (v5Net && v5Net !== vccNet && boards === 1) {
    assignRail('B+', v5Net, fmtVolts(v5Volts, '+'), '#ea580c');
  } else if (vccNet) {
    assignRail('B+', vccNet, fmtVolts(vccVolts, '+'), '#dc2626');
  } else {
    assignRail('B+', null, '+', '#dc2626');
  }

  if (boards === 2) {
    assignRail('T2-', '0', 'GND', '#2563eb');
    assignRail('B2-', '0', 'GND', '#2563eb');
    if (v5Net) {
      const c5 = v5Net === vccNet ? '#dc2626' : '#ea580c';
      assignRail('T2+', v5Net, fmtVolts(v5Volts, '+'), c5);
      assignRail('B2+', v5Net, fmtVolts(v5Volts, '+'), c5);
    } else if (vccNet && vccVolts <= 5.5) {
      assignRail('T2+', vccNet, fmtVolts(vccVolts, '+'), '#dc2626');
      assignRail('B2+', vccNet, fmtVolts(vccVolts, '+'), '#dc2626');
    } else {
      assignRail('T2+', null, '5V', '#ea580c');
      assignRail('B2+', null, '5V', '#ea580c');
    }
  }

  return { nets: [...netSet], vccNet, vccVolts, v5Net, v5Volts, veeNet, veeVolts, colors, railNetMap, railLabelMap, railColorMap, netToRails };
}

function expandSafetyParts(rawParts, boards = 1) {
  const packed = packLogicGates(rawParts);
  const srcParts = packed.parts;
  const preMeta = classifyNets(srcParts, boards);
  const warnings = [];
  const infos = [...packed.packNotes];
  const out = [];
  const usedRefs = new Set(srcParts.map(p => p.ref));
  const uniqueRef = base => {
    let r = base, n = 2;
    while (usedRefs.has(r)) r = `${base}_${n++}`;
    usedRefs.add(r);
    return r;
  };
  let warnedNo5V = false;
  let hasDep = false;
  let hasAutoSupply = srcParts.some(p => p.autoSupply);

  if (hasAutoSupply) {
    infos.push('數位邏輯電路已自動配置 +5V 直流電源（V5）供 74HCxx（Pin 14）與輸入開關使用。');
  }

  for (const p of srcParts) {
    if (IS_DEP(p.pkg)) hasDep = true;

    // 3a. 74HCxx DIP-14: ONLY connect Pin 14 to <= 5.5V supply; ALWAYS reserve physical Pin 14 hole & strip!
    if (IS_DIP14(p.pkg)) {
      if (preMeta.v5Net && !p.pins.some(x => x.dipPin === 14)) {
        out.push({ ...p, pins: [...p.pins, { name: '14 (VCC +5V)', dipPin: 14, rowPref: 'e', colOff: 0, net: preMeta.v5Net, pinRole: 'VCC' }] });
      } else {
        const pins14 = p.pins.some(x => x.dipPin === 14) ? p.pins
          : [...p.pins, { name: '14 (未接電源·空接)', dipPin: 14, rowPref: 'e', colOff: 0, net: `NC:${p.ref}:14`, unusedOut: true }];
        out.push({ ...p, pins: pins14 });
        if (!preMeta.v5Net && !warnedNo5V) {
          warnedNo5V = true;
          const vTxt = preMeta.vccVolts ? `（現有電源 ${fmtVolts(preMeta.vccVolts, '+')} 會燒毀 74HC）` : '';
          warnings.push(`電源安全保護：74HCxx 數位邏輯 IC 最高耐壓 6V，網表缺少 ≤5V 電源${vTxt}，已拒絕自動連接 Pin 14；實作請另接 5V 電源。`);
        }
      }
      continue;
    }

    // 3b. Logic Output LED: auto-insert 330Ω current-limiting resistor
    if (p.pkg === 'LED_OUT') {
      const sigNet = p.pins[0].net;
      const gndNet = p.pins[1].net;
      const midNet = `${p.ref}_LED_A`;
      out.push({
        ref: uniqueRef(`R_${p.ref}`), type: 'R', pkg: 'RES_AXIAL', val: '330',
        autoSafety: 'LED 限流電阻', digitalBoard: true,
        pins: [{ name: '1', net: sigNet }, { name: '2', net: midNet }],
      });
      out.push({ ...p, pins: [{ name: 'A(+)', net: midNet }, { name: 'K(-)', net: gndNet }] });
      continue;
    }

    // 3c. Logic Input Switch: connect to +5V & add 10kΩ pull-down to GND
    if (p.pkg === 'DIP_SW_IN') {
      const outNet = p.pins[0].net;
      const refNet = p.pins[1].net;
      if (preMeta.v5Net) {
        out.push({ ...p, pins: [{ name: 'IN(+5V)', net: preMeta.v5Net }, { name: 'OUT', net: outNet }] });
      } else {
        out.push(p);
        warnings.push(`輸入開關 ${p.ref} 缺少 5V 電源，已補上 10kΩ 下拉電阻防浮接，實作請將開關另一端接至 +5V。`);
      }
      out.push({
        ref: uniqueRef(`R_PD_${p.ref}`), type: 'R', pkg: 'RES_AXIAL', val: '10k',
        autoSafety: '防浮接下拉電阻', digitalBoard: true,
        pins: [{ name: '1', net: outNet }, { name: '2', net: refNet }],
      });
      continue;
    }

    // 3e. Op-Amp (E syntax without ±V) & DIP-8 unused pin reservation
    if (p.pkg === 'DIP8_LM741' || IS_DEP(p.pkg)) {
      let pins = [...p.pins], missing = !!p.missingPowerPins;
      if (p.pkg === 'DIP8_LM741' && missing) {
        if (preMeta.vccNet && preMeta.veeNet) {
          if (!pins.some(x => x.dipPin === 4)) pins.push({ name: '4 (V-)', dipPin: 4, rowPref: 'f', colOff: 3, net: preMeta.veeNet });
          if (!pins.some(x => x.dipPin === 7)) pins.push({ name: '7 (V+)', dipPin: 7, rowPref: 'e', colOff: 1, net: preMeta.vccNet });
          missing = false;
          infos.push(`${p.ref}（LM741）網表未寫明電源腳，已自動接至 ${preMeta.vccNet}（Pin 7）與 ${preMeta.veeNet}（Pin 4）。`);
        } else {
          warnings.push(`${p.ref}（LM741 運算放大器）未接 Pin 7 (+12V) 與 Pin 4 (−12V) 電源：實作時必須加上 ±12V 雙電源才能動作！`);
        }
      }
      for (let dp = 1; dp <= 8; dp++) {
        if (!pins.some(x => x.dipPin === dp)) pins.push({ name: `${dp} (空接)`, dipPin: dp, ...dip8Pos(dp), net: `NC:${p.ref}:${dp}`, unusedOut: true });
      }
      out.push({ ...p, pins, missingPowerPins: missing });
      continue;
    }

    out.push(p);
  }

  if (hasDep) {
    infos.push('受控源（EE / G / H / F）為電路學「示意模組」：實驗室無此單顆 IC，實作須以運放與電阻搭接（H / F 控制電流路徑於麵包板上僅為示意）。');
  }

  return { parts: out, meta: classifyNets(out, boards), warnings, infos };
}

function boardStats(parts) {
  const bp = expandSafetyParts(parts, 2).parts.filter(p => !IS_BENCH(p.pkg));
  const dip14 = bp.filter(p => IS_DIP14(p.pkg)).length;
  const dep = bp.filter(p => IS_DEP(p.pkg)).length;
  const sw = bp.filter(p => IS_SW(p.pkg)).length;
  const op = bp.filter(p => p.pkg === 'DIP8_LM741').length;
  return { bp, dip14, dep, sw, op, centerCols: dip14 * 8 + (op + dep) * 5 + sw * 4, hasAnalog: bp.some(p => !IS_BOARD1_PREF(p)) };
}

function minRequiredBoard(parts) {
  const s = boardStats(parts);
  if (s.bp.length >= 16 || s.centerCols > 50 || (s.dip14 >= 2 && s.dep >= 2)) return '1660';
  if (s.bp.length > 8 || s.dip14 >= 1 || s.centerCols > 18) return '830';
  return '400';
}

function chooseBoardSpec(parts, userChoice) {
  if (userChoice && userChoice !== 'auto' && BOARD_SPECS[userChoice]) return BOARD_SPECS[userChoice];
  const s = boardStats(parts);
  if (s.bp.length >= 16 || (s.hasAnalog && s.dip14 >= 2 && s.dep >= 2) || (s.dip14 >= 6 && s.bp.length >= 12)) return BOARD_SPECS['1660'];
  if (s.bp.length <= 3 && s.dip14 === 0 && s.dep === 0 && s.op === 0) return BOARD_SPECS['400'];
  return BOARD_SPECS['830'];
}

export function verifyLVS(placed, routedWires, benchInstruments, geom) {
  const uf = new Map();
  const find = x => { if (!uf.has(x)) uf.set(x, x); while (uf.get(x) !== x) { uf.set(x, uf.get(uf.get(x))); x = uf.get(x); } return x; };
  const uni = (a, b) => { a = find(a); b = find(b); if (a !== b) uf.set(a, b); };

  const inBounds = h => h && Number.isInteger(h.col) && h.col >= 1 && h.col <= geom.spec.cols && geom.rowY[h.row] != null;
  const trueStrip = h => geom.holeToStrip(h.row, h.col);

  const holeSeen = new Set();
  let holeCollisions = 0, outOfBounds = 0, missingProbes = 0;
  const netRoots = new Map(), rootNets = new Map();

  for (const w of routedWires) {
    if (!inBounds(w.from) || !inBounds(w.to)) { outOfBounds++; continue; }
    uni(trueStrip(w.from), trueStrip(w.to));
    for (const h of [w.from, w.to]) {
      const hk = holeKey(h.row, h.col);
      if (holeSeen.has(hk)) holeCollisions++;
      holeSeen.add(hk);
    }
  }

  const recordPin = (h, net) => {
    if (!inBounds(h)) { outOfBounds++; return; }
    const hk = holeKey(h.row, h.col);
    if (holeSeen.has(hk)) holeCollisions++;
    holeSeen.add(hk);
    const r = find(trueStrip(h));
    if (!netRoots.has(net)) netRoots.set(net, new Set());
    netRoots.get(net).add(r);
    if (!rootNets.has(r)) rootNets.set(r, new Set());
    rootNets.get(r).add(net);
  };

  for (const pl of placed) for (const ph of pl.pinHoles) recordPin(ph, ph.net);
  const missingProbeList = [];
  for (const bi of benchInstruments) {
    for (const pr of bi.probes) {
      if (!pr.hole) {
        missingProbes++;
        missingProbeList.push(`${bi.part.ref}.${pr.pin.name}(${pr.pin.net})`);
        continue;
      }
      recordPin(pr.hole, pr.pin.net);
    }
  }

  let opens = missingProbes, shorts = 0;
  const openNets = [...missingProbeList], shortPairs = [];
  for (const [net, rs] of netRoots.entries()) if (rs.size > 1) { opens += rs.size - 1; openNets.push(net); }
  for (const [r, ns] of rootNets.entries()) if (ns.size > 1) { shorts += ns.size - 1; shortPairs.push([...ns].join('↔')); }
  const ok = opens === 0 && shorts === 0 && holeCollisions === 0 && missingProbes === 0 && outOfBounds === 0;
  return { ok, opens, shorts, holeCollisions, missingProbes, outOfBounds, openNets, shortPairs };
}

function buildSteps(placed, routedWires, benchInstruments, geom) {
  const steps = [];
  const mkPin = (label, shortLabel, h) => ({ label, shortLabel, hole: `${h.row}${h.col}`, row: h.row, col: h.col, net: h.net });
  const rank = p => IS_CENTER_IC(p.part.pkg) ? 0 : IS_SW(p.part.pkg) ? 1 : IS_3PIN(p.part.pkg) ? 2 : 3;
  const sorted = [...placed].sort((a, b) => a.board - b.board || rank(a) - rank(b) || a.col - b.col);

  for (const pl of sorted) {
    const p = pl.part;
    const pkgZh = PKG_LABELS[p.pkg] || p.pkg;
    let hint = '', pins = [];
    const [h1, h2] = pl.pinHoles;

    if (IS_DIP14(p.pkg) && Array.isArray(p.packedGates) && p.packedGates.length) {
      const pin1Hole = `f${pl.board === 1 ? '2' : ''}${pl.col}`;
      const pwrHoles = pl.pinHoles.filter(h => (h.dipPin === 14 || h.dipPin === 7) && !h.unusedOut);
      const gateRefs = p.packedGates.map(g => g.ref).join('、');
      const pwrPins = pwrHoles.map(h => mkPin(h.dipPin === 14 ? '電源 14 腳(+5V)' : '接地 7 腳(GND)', `P${h.dipPin}`, h));
      const pwrStr = pwrPins.map(x => `${x.label} → ${x.hole}`).join('、');
      steps.push({
        index: steps.length + 1, kind: 'part', id: p.ref, net: null,
        title: `放置 ${p.ref}（${p.val}，使用 ${p.packedGates.length}/${p.gateCapacity} 個閘：${gateRefs}）`,
        hint: `DIP-14 缺口朝左跨中央溝槽，第 1 腳對準 ${pin1Hole}；先確認 14 腳(+5V) 與 7 腳(GND)`,
        pins: pwrPins,
        plainText: `放置 ${p.ref}（${p.val}，含 ${gateRefs}）：第 1 腳對準 ${pin1Hole}，${pwrStr}`,
      });
      for (const g of p.packedGates) {
        const gHoles = g.pins.map(gp => pl.pinHoles.find(ph => ph.dipPin === gp.dipPin)).filter(Boolean);
        const gPins = gHoles.map(h => mkPin(`${h.pinRole} 腳 ${h.dipPin}`, `${h.pinRole}(${h.dipPin})`, h));
        const gStr = gPins.map(x => `${x.label} → ${x.hole}`).join('、');
        steps.push({
          index: steps.length + 1, kind: 'gate', id: p.ref, net: null,
          title: `${g.ref} 用 ${p.val}（${p.ref}）的第 ${g.slotIdx} 個閘`,
          hint: `同一顆 ${p.val} 內含 ${p.gateCapacity} 個獨立 ${p.gateName} 閘，${g.ref} 分配於第 ${g.slotIdx} 個閘`,
          pins: gPins,
          plainText: `${g.ref} 用 ${p.val} 的第 ${g.slotIdx} 個閘：${gStr}`,
        });
      }
      const unusedHoles = pl.pinHoles.filter(h => h.unusedGnd);
      if (unusedHoles.length) {
        const uPins = unusedHoles.map(h => mkPin(`腳 ${h.dipPin}(${h.pinRole})`, `P${h.dipPin}`, h));
        const uStr = uPins.map(x => `${x.label} → ${x.hole}`).join('、');
        const unusedGates = p.gateCapacity - p.packedGates.length;
        steps.push({
          index: steps.length + 1, kind: 'unused_gnd', id: p.ref, net: '0',
          title: `${p.ref}（${p.val}）未使用的 ${unusedGates} 個閘輸入接地`,
          hint: 'CMOS 未使用的輸入腳不可浮接（會造成雜訊與發熱），全部接至 GND；未使用的輸出腳保持空接',
          pins: uPins,
          plainText: `${p.ref}（${p.val}）未使用輸入接地：${uStr}（未使用輸出保持空接）`,
        });
      }
      continue;
    }

    if (IS_CENTER_IC(p.pkg)) {
      const pin1Hole = `f${pl.board === 1 ? '2' : ''}${pl.col}`;
      hint = IS_DEP(p.pkg)
        ? `示意模組（實驗室無此單顆 IC），缺口朝左跨溝槽，第 1 腳對準 ${pin1Hole}`
        : `${IS_DIP14(p.pkg) ? 'DIP-14' : 'DIP-8'} 缺口朝左跨中央溝槽，第 1 腳對準 ${pin1Hole}`;
      pins = pl.pinHoles.filter(h => !h.unusedOut).map(h => mkPin(`第 ${h.name} 腳`, `P${h.dipPin}`, h));
    } else if (p.pkg === 'TO92_NPN' || p.pkg === 'TO92_PNP') {
      hint = 'TO-92 平面朝向自己，由左至右為 E-B-C';
      const nm = { E: '射極 E', B: '基極 B', C: '集極 C' };
      pins = pl.pinHoles.map(h => mkPin(nm[h.name] || h.name, h.name, h));
    } else if (p.pkg === 'TO220_MOSFET') {
      hint = 'TO-220 印字面朝自己，由左至右為 G-D-S';
      const nm = { G: '閘極 G', D: '汲極 D', S: '源極 S' };
      pins = pl.pinHoles.map(h => mkPin(nm[h.name] || h.name, h.name, h));
    } else if (p.pkg === 'POT_TRIM') {
      hint = '微調電位器，中間腳為滑動端 W';
      pins = pl.pinHoles.map(h => mkPin(h.name, h.name[0], h));
    } else if (p.pkg === 'DIODE_DO41') {
      hint = '有極性：銀環端為負極 K(−)';
      pins = [mkPin('正極 A(黑端)', 'A(+)', h1), mkPin('負極 K(銀環)', 'K(−)', h2)];
    } else if (p.pkg === 'LED_5MM' || p.pkg === 'LED_OUT') {
      hint = '有極性：長腳正極(+)、短腳平邊負極(−)';
      pins = [mkPin('長腳正極(+)', '+', h1), mkPin('短腳負極(−)', '−', h2)];
    } else if (p.pkg === 'CAP_ELEC') {
      hint = '有極性：長腳正極(+)、白條側負極(−)';
      pins = [mkPin('長腳正極(+)', '+', h1), mkPin('白條負極(−)', '−', h2)];
    } else if (p.pkg === 'DIP_SW_IN') {
      hint = '輸入撥碼開關跨中央溝槽，ON 時輸出 HIGH (+5V)';
      pins = pl.pinHoles.map(h => mkPin(h.name, h.name, h));
    } else {
      if (p.pkg === 'RES_AXIAL') hint = `色碼 ${resistorBands(p.val).map(b => b.name).join('-')}（±5%），無極性${p.autoSafety ? ` · ${p.autoSafety}` : ''}`;
      else if (p.pkg === 'CAP_CER') hint = `表面代碼 ${ceramicCode(p.val)}，無極性`;
      else if (p.pkg === 'CAP_MYLAR') hint = `表面代碼 ${ceramicCode(p.val)}K，無極性`;
      else if (p.pkg === 'SWITCH_TACT') hint = '輕觸開關跨中央溝槽';
      const vert = h1.col === h2.col;
      const ord = vert ? (geom.rowY[h1.row] <= geom.rowY[h2.row] ? [h1, h2] : [h2, h1]) : (h1.col <= h2.col ? [h1, h2] : [h2, h1]);
      pins = vert ? [mkPin('上腳', '上', ord[0]), mkPin('下腳', '下', ord[1])] : [mkPin('左腳', '左', ord[0]), mkPin('右腳', '右', ord[1])];
    }

    const pinStr = pins.map(x => `${x.label}插 ${x.hole}`).join('、');
    steps.push({ index: steps.length + 1, kind: 'part', id: p.ref, net: null, title: `${p.ref}（${pkgZh} ${p.val}）`, hint, pins, plainText: `${p.ref}（${pkgZh} ${p.val}）：${pinStr}${hint ? `（${hint}）` : ''}` });
  }

  for (const w of routedWires) {
    const netLbl = w.net === '0' ? 'GND 接地線（黑）' : `節點 ${w.net} 跳線`;
    const pins = [mkPin('起點', '起', { ...w.from, net: w.net }), mkPin('終點', '終', { ...w.to, net: w.net })];
    steps.push({ index: steps.length + 1, kind: 'wire', id: w.id, net: w.net, title: `${w.id}（${netLbl}）`, hint: w.kind === 'tie' ? '跨電源軌並聯跳線' : (w.kind === 'rail' ? '連接元件至電源／接地軌' : '訊號節點跳線'), pins, plainText: `${w.id}（${netLbl}）：一端插 ${w.from.row}${w.from.col}、另一端插 ${w.to.row}${w.to.col}` });
  }

  for (const bi of benchInstruments) {
    const p = bi.part;
    const pkgZh = PKG_LABELS[p.pkg] || p.pkg;
    const pins = bi.probes.filter(pr => pr.hole).map(pr => mkPin(pr.pin.name, pr.pin.name.replace(/\(.*\)/, ''), { ...pr.hole, net: pr.pin.net }));
    const pinStr = pins.map(x => `${x.label}插 ${x.hole}`).join('、');
    const hint = p.pkg === 'METER_DMM' ? (p.val === 'A' ? '切至 mA 電流檔，務必串聯於迴路' : '切至 V 電壓檔，並聯於待測兩點') : '';
    steps.push({ index: steps.length + 1, kind: 'bench', id: p.ref, net: p.pins[0]?.net || null, title: `${p.ref}（${pkgZh} ${p.val}）`, hint, pins, plainText: `${p.ref}（${pkgZh}）：${pinStr}${hint ? `（${hint}）` : ''}` });
  }
  return steps;
}

function autoPlaceAndRouteSingle(rawParts, geom, seed = 1) {
  let rngState = (seed * 1664525 + 1013904223) >>> 0;
  const rand = () => { rngState = (rngState * 1664525 + 1013904223) >>> 0; return rngState / 4294967296; };

  const spec = geom.spec;
  const COLS = spec.cols;
  const expanded = expandSafetyParts(rawParts, spec.boards);
  const enrichedParts = expanded.parts;
  const meta = expanded.meta;
  const warnings = expanded.warnings;
  const infos = expanded.infos;

  const benchParts = enrichedParts.filter(p => IS_BENCH(p.pkg));
  const boardParts = enrichedParts.filter(p => !IS_BENCH(p.pkg));

  const benchProbeCount = new Map();
  for (const bp of benchParts) {
    for (const pin of bp.pins) {
      if (!meta.netToRails.has(pin.net)) benchProbeCount.set(pin.net, (benchProbeCount.get(pin.net) || 0) + 1);
    }
  }

  const hasAnalog = boardParts.some(p => !IS_BOARD1_PREF(p));
  const assignBoard = p => (spec.boards === 2 && hasAnalog && IS_BOARD1_PREF(p)) ? 1 : 0;
  const boardGroups = [[], []];
  for (const p of boardParts) boardGroups[assignBoard(p)].push(p);

  const targetColOf = new Map();
  const maxBoardParts = Math.max(boardGroups[0].length, boardGroups[1].length);
  const minColBound = COLS <= 32 ? 3 : (maxBoardParts >= 10 ? 4 : 6);
  const maxColBound = COLS <= 32 ? COLS - 2 : (maxBoardParts >= 10 ? COLS - 3 : COLS - 4);

  for (let b = 0; b < spec.boards; b++) {
    const grp = boardGroups[b];
    if (!grp.length) continue;
    const sMin = grp.length >= 10 ? minColBound : Math.max(minColBound, Math.round(COLS * 0.22));
    const sMax = grp.length >= 10 ? maxColBound - 5 : Math.min(maxColBound - 4, Math.round(COLS * 0.76));
    grp.forEach((p, idx) => {
      const frac = grp.length <= 1 ? 0.5 : idx / (grp.length - 1);
      targetColOf.set(p.ref, sMin + frac * (sMax - sMin));
    });
  }

  function partSpan(part) {
    if (IS_DIP14(part.pkg)) return 6;
    if (part.pkg === 'DIP8_LM741' || IS_DEP(part.pkg)) return 3;
    if (IS_SW(part.pkg) || IS_3PIN(part.pkg) || ['CAP_ELEC', 'CAP_CER', 'CAP_MYLAR', 'LED_5MM', 'LED_OUT', 'BUZZER_PIEZO'].includes(part.pkg)) return 2;
    return part.pkg === 'DIODE_DO41' || COLS <= 32 ? 3 : 4;
  }

  function makePinHoles(part, cfg) {
    const sfx = cfg.board === 1 ? '2' : '';
    if (IS_CENTER_IC(part.pkg)) {
      return part.pins.map(pin => {
        const r = pin.rowPref + sfx, c = cfg.col + pin.colOff;
        return { name: pin.name, net: pin.net, dipPin: pin.dipPin, gateRef: pin.gateRef, slotIdx: pin.slotIdx, pinRole: pin.pinRole, unusedGnd: !!pin.unusedGnd, unusedOut: !!pin.unusedOut, row: r, col: c, strip: geom.holeToStrip(r, c), board: cfg.board };
      });
    }
    if (IS_3PIN(part.pkg)) {
      const r = (cfg.side === 'U' ? 'd' : 'g') + sfx;
      return part.pins.map((pin, idx) => ({ name: pin.name, net: pin.net, row: r, col: cfg.col + idx, strip: geom.holeToStrip(r, cfg.col + idx), board: cfg.board }));
    }
    if (IS_SW(part.pkg)) {
      const r = 'e' + sfx, [a, b] = cfg.flip ? [cfg.col + 2, cfg.col] : [cfg.col, cfg.col + 2];
      return [
        { name: part.pins[0].name, net: part.pins[0].net, row: r, col: a, strip: geom.holeToStrip(r, a), board: cfg.board },
        { name: part.pins[1].name, net: part.pins[1].net, row: r, col: b, strip: geom.holeToStrip(r, b), board: cfg.board },
      ];
    }
    if (cfg.straddle) {
      const [r1, r2] = cfg.flip ? ['f' + sfx, 'e' + sfx] : ['e' + sfx, 'f' + sfx];
      return [
        { name: part.pins[0].name, net: part.pins[0].net, row: r1, col: cfg.col, strip: geom.holeToStrip(r1, cfg.col), board: cfg.board },
        { name: part.pins[1].name, net: part.pins[1].net, row: r2, col: cfg.col, strip: geom.holeToStrip(r2, cfg.col), board: cfg.board },
      ];
    }
    const r = cfg.row + sfx, [c1, c2] = cfg.flip ? [cfg.col + cfg.span, cfg.col] : [cfg.col, cfg.col + cfg.span];
    return [
      { name: part.pins[0].name, net: part.pins[0].net, row: r, col: c1, strip: geom.holeToStrip(r, c1), board: cfg.board },
      { name: part.pins[1].name, net: part.pins[1].net, row: r, col: c2, strip: geom.holeToStrip(r, c2), board: cfg.board },
    ];
  }

  const nextInitCol = [minColBound, minColBound];
  const state = boardParts.map((part, idx) => {
    const b = assignBoard(part), sp = partSpan(part);
    let c = Math.round(targetColOf.get(part.ref) ?? nextInitCol[b]);
    if (IS_CENTER_IC(part.pkg) || IS_SW(part.pkg)) {
      c = Math.max(nextInitCol[b], Math.min(maxColBound - sp, c));
      nextInitCol[b] = Math.min(maxColBound - sp, c + sp + 2);
      return { part, board: b, col: c, row: 'e', span: sp, side: 'STRADDLE', straddle: true, flip: false };
    }
    c = Math.max(minColBound, Math.min(maxColBound - sp, c));
    if (IS_3PIN(part.pkg)) return { part, board: b, col: c, row: 'g', span: sp, side: idx % 2 === 0 ? 'L' : 'U', straddle: false, flip: false };
    const side = idx % 2 === 0 ? 'U' : 'L';
    return { part, board: b, col: c, row: side === 'U' ? 'c' : 'h', span: sp, side, straddle: false, flip: false };
  });

  const rowOrder = { a: 0, b: 1, c: 2, d: 3, e: 4, f: 6, g: 7, h: 8, i: 9, j: 10 };

  function evaluate(cfgs) {
    let cost = 0;
    const stripNets = new Map(), stripCount = new Map(), holeUsed = new Set(), bodyCells = new Set(), netStrips = new Map();

    for (const cfg of cfgs) {
      const sfx = cfg.board === 1 ? '2' : '', phs = makePinHoles(cfg.part, cfg);
      const isCenterIC = IS_CENTER_IC(cfg.part.pkg), isSw = IS_SW(cfg.part.pkg), is3P = IS_3PIN(cfg.part.pkg);

      if (isCenterIC) {
        for (let dc = 0; dc <= cfg.span; dc++) {
          for (const r of ['d', 'e', 'f', 'g']) {
            const k = holeKey(r + sfx, cfg.col + dc);
            if (bodyCells.has(k)) cost += 900;
            bodyCells.add(k);
          }
          holeUsed.add(holeKey('e' + sfx, cfg.col + dc));
          holeUsed.add(holeKey('f' + sfx, cfg.col + dc));
        }
      } else if (isSw) {
        for (let dc = 0; dc <= 2; dc++) {
          for (const r of ['d', 'e', 'f', 'g']) {
            const k = holeKey(r + sfx, cfg.col + dc);
            if (bodyCells.has(k)) cost += 800;
            bodyCells.add(k);
          }
          if (dc !== 1) { holeUsed.add(holeKey('e' + sfx, cfg.col + dc)); holeUsed.add(holeKey('f' + sfx, cfg.col + dc)); }
        }
      } else if (is3P) {
        for (let dc = 0; dc <= 2; dc++) {
          for (const rr of [(cfg.side === 'U' ? 'd' : 'g') + sfx, (cfg.side === 'U' ? 'c' : 'h') + sfx]) {
            const k = holeKey(rr, cfg.col + dc);
            if (bodyCells.has(k)) cost += 700;
            bodyCells.add(k);
          }
        }
      } else if (cfg.straddle) {
        for (const r of ['e', 'f']) {
          const k = holeKey(r + sfx, cfg.col);
          if (bodyCells.has(k)) cost += 550;
          bodyCells.add(k);
        }
      } else {
        const cMin = Math.min(phs[0].col, phs[1].col), cMax = Math.max(phs[0].col, phs[1].col);
        for (let cc = cMin; cc <= cMax; cc++) {
          const k = holeKey(cfg.row + sfx, cc);
          if (bodyCells.has(k)) cost += 500;
          bodyCells.add(k);
        }
      }

      for (const ph of phs) {
        const hk = holeKey(ph.row, ph.col);
        if (!isCenterIC && !isSw) {
          if (holeUsed.has(hk)) cost += 1100;
          holeUsed.add(hk);
        }
        if (!stripNets.has(ph.strip)) stripNets.set(ph.strip, new Set());
        stripNets.get(ph.strip).add(ph.net);
        stripCount.set(ph.strip, (stripCount.get(ph.strip) || 0) + 1);
        if (!netStrips.has(ph.net)) netStrips.set(ph.net, []);
        netStrips.get(ph.net).push({ strip: ph.strip, side: ph.strip[0], col: ph.col, board: ph.board });
      }
    }

    for (const [st, nset] of stripNets.entries()) {
      if (nset.size > 1) cost += 6000 * (nset.size - 1);
      const cnt = stripCount.get(st);
      if (cnt >= 4) cost += 2200 * (cnt - 3);
      else if (cnt > 2 && benchProbeCount.has([...nset][0])) cost += 450 * (cnt - 2);
    }

    for (const [net, arr] of netStrips.entries()) {
      const uniq = new Map();
      for (const it of arr) uniq.set(it.strip, it);
      const list = [...uniq.values()];
      if (meta.netToRails.has(net)) cost += list.length * 4;
      else if (list.length > 1) {
        list.sort((a, b) => a.board - b.board || a.col - b.col);
        cost += (list.length - 1) * 18;
        for (let i = 1; i < list.length; i++) {
          const dx = Math.abs(list[i].col - list[i - 1].col);
          const dy = list[i].board !== list[i - 1].board ? 8 : (list[i].side === list[i - 1].side ? 0 : 4);
          cost += dx * 2.1 + dy * 2.4;
        }
      }
    }

    for (let b = 0; b < spec.boards; b++) {
      const bCfgs = cfgs.filter(c => c.board === b);
      const horiz = bCfgs.filter(c => !c.straddle && !IS_CENTER_IC(c.part.pkg) && !IS_SW(c.part.pkg) && !IS_3PIN(c.part.pkg));
      for (let i = 0; i < horiz.length; i++) {
        const a = horiz[i], ra = rowOrder[a.row];
        for (let j = i + 1; j < horiz.length; j++) {
          const b2 = horiz[j];
          if (Math.abs(ra - rowOrder[b2.row]) === 1 && a.col <= b2.col + b2.span && b2.col <= a.col + a.span) cost += 42;
        }
      }
      const centerICs = bCfgs.filter(c => IS_CENTER_IC(c.part.pkg) || IS_SW(c.part.pkg));
      for (let i = 0; i < centerICs.length; i++) {
        for (let j = i + 1; j < centerICs.length; j++) {
          const a = centerICs[i], b2 = centerICs[j];
          if (Math.max(b2.col - (a.col + a.span), a.col - (b2.col + b2.span)) <= 1) cost += 260;
        }
      }
    }

    for (const cfg of cfgs) {
      if (cfg.col < minColBound || cfg.col + cfg.span > maxColBound) cost += 180;
      cost += Math.abs(cfg.col - (targetColOf.get(cfg.part.ref) ?? (COLS / 2))) * 0.45;
    }
    return cost;
  }

  let bestState = state.map(c => ({ ...c })), bestCost = state.length ? evaluate(state) : 0, curCost = bestCost;

  if (state.length) {
    const ITERS = boardParts.length >= 16 ? 3800 : 2400;
    for (let it = 0; it < ITERS; it++) {
      const T = 75 * Math.pow(0.01, it / ITERS);
      const idx = Math.floor(rand() * state.length), old = state[idx], next = { ...old }, move = rand();

      if (IS_CENTER_IC(old.part.pkg)) {
        next.col = Math.max(minColBound, Math.min(maxColBound - next.span, old.col + Math.round((rand() - 0.5) * 14)));
      } else if (IS_SW(old.part.pkg)) {
        if (move < 0.78) next.col = Math.max(minColBound, Math.min(maxColBound - next.span, old.col + Math.round((rand() - 0.5) * 14)));
        else next.flip = !old.flip;
      } else if (IS_3PIN(old.part.pkg)) {
        if (move < 0.74) next.col = Math.max(minColBound, Math.min(maxColBound - next.span, old.col + Math.round((rand() - 0.5) * 14)));
        else { next.side = old.side === 'U' ? 'L' : 'U'; next.row = next.side === 'U' ? 'd' : 'g'; }
      } else {
        if (move < 0.42) {
          next.col = Math.max(minColBound, Math.min(maxColBound - next.span, old.col + Math.round((rand() - 0.5) * 16)));
        } else if (move < 0.65) {
          if (rand() < 0.22) { next.straddle = true; next.row = 'e'; next.side = 'STRADDLE'; }
          else {
            next.straddle = false;
            const isTop = rand() < 0.5;
            next.side = isTop ? 'U' : 'L';
            next.row = isTop ? ['b', 'c', 'd'][Math.floor(rand() * 3)] : ['g', 'h', 'i'][Math.floor(rand() * 3)];
            if (next.col + next.span > maxColBound) next.col = maxColBound - next.span;
          }
        } else if (move < 0.84) {
          next.flip = !old.flip;
        } else {
          const baseSp = partSpan(old.part);
          const spans = baseSp <= 2 ? [2, 3] : (COLS <= 32 ? [2, 3, 4] : [3, 4, 5]);
          next.span = spans[Math.floor(rand() * spans.length)];
          if (next.col + next.span > maxColBound) next.col = maxColBound - next.span;
        }
      }

      state[idx] = next;
      const nc = evaluate(state), dE = nc - curCost;
      if (dE <= 0 || rand() < Math.exp(-dE / Math.max(0.1, T))) {
        curCost = nc;
        if (nc < bestCost) { bestCost = nc; bestState = state.map(c => ({ ...c })); }
      } else state[idx] = old;
    }
  }

  const placed = bestState.map(cfg => ({ ...cfg, pinHoles: makePinHoles(cfg.part, cfg) }));
  const usedHoles = new Set(), bodyObstacles = new Set(), stripMap = new Map();

  for (const pl of placed) {
    const sfx = pl.board === 1 ? '2' : '';
    if (IS_CENTER_IC(pl.part.pkg)) {
      for (let dc = 0; dc <= pl.span; dc++) {
        usedHoles.add(holeKey('e' + sfx, pl.col + dc));
        usedHoles.add(holeKey('f' + sfx, pl.col + dc));
        for (const r of ['e', 'TRENCH', 'f']) bodyObstacles.add(`${geom.rowToGy[r + sfx]}:${pl.col + dc}`);
      }
    } else if (IS_SW(pl.part.pkg)) {
      for (let dc = 0; dc <= 2; dc++) {
        if (dc !== 1) { usedHoles.add(holeKey('e' + sfx, pl.col + dc)); usedHoles.add(holeKey('f' + sfx, pl.col + dc)); }
        for (const r of ['e', 'TRENCH', 'f']) bodyObstacles.add(`${geom.rowToGy[r + sfx]}:${pl.col + dc}`);
      }
    } else if (IS_3PIN(pl.part.pkg)) {
      const r = (pl.side === 'U' ? 'd' : 'g') + sfx, rb = (pl.side === 'U' ? 'c' : 'h') + sfx;
      for (let dc = 0; dc <= 2; dc++) { bodyObstacles.add(`${geom.rowToGy[r]}:${pl.col + dc}`); bodyObstacles.add(`${geom.rowToGy[rb]}:${pl.col + dc}`); }
    } else if (!pl.straddle) {
      const cMin = Math.min(pl.pinHoles[0].col, pl.pinHoles[1].col), cMax = Math.max(pl.pinHoles[0].col, pl.pinHoles[1].col);
      for (let cc = cMin; cc <= cMax; cc++) bodyObstacles.add(`${geom.rowToGy[pl.row + sfx]}:${cc}`);
    } else {
      bodyObstacles.add(`${geom.rowToGy['TRENCH' + sfx]}:${pl.col}`);
    }
    for (const ph of pl.pinHoles) {
      usedHoles.add(holeKey(ph.row, ph.col));
      if (!stripMap.has(ph.strip)) stripMap.set(ph.strip, { net: ph.net, side: ph.strip[0], col: ph.col, board: ph.board, pins: [] });
      stripMap.get(ph.strip).pins.push(ph);
    }
  }

  const validRailCols = geom.railCols();
  function stripRows(strip) {
    const isB2 = strip.includes('2_');
    const sfx = isB2 ? '2' : '';
    const side = strip[0];
    const col = parseInt(strip.replace(/^[UL](2_)?/, ''), 10);
    const rows = (side === 'U' ? ['a', 'b', 'c', 'd', 'e'] : ['j', 'i', 'h', 'g', 'f']).map(r => r + sfx);
    return { col, rows, isB2, sfx, side };
  }
  function countFreeHoles(strip) {
    if (/^[TB]2?[+-]$/.test(strip)) return validRailCols.filter(c => !usedHoles.has(holeKey(strip, c))).length;
    const { col, rows } = stripRows(strip);
    return rows.filter(r => !usedHoles.has(holeKey(r, col))).length;
  }
  function pickFreeHole(strip, prefRow = null, nearCol = Math.round(COLS / 2)) {
    if (/^[TB]2?[+-]$/.test(strip)) {
      let bestC = null, bestD = 999;
      for (const c of validRailCols) {
        if (usedHoles.has(holeKey(strip, c))) continue;
        const d = Math.abs(c - nearCol);
        if (d < bestD) { bestD = d; bestC = c; }
      }
      if (bestC === null) return null;
      usedHoles.add(holeKey(strip, bestC));
      return { row: strip, col: bestC, gy: geom.rowToGy[strip], gx: bestC };
    }
    const { col, rows } = stripRows(strip);
    const targetGy = prefRow && geom.rowToGy[prefRow] != null ? geom.rowToGy[prefRow] : geom.rowToGy[rows[0]];
    const avail = rows.filter(r => !usedHoles.has(holeKey(r, col)));
    if (!avail.length) return null;
    avail.sort((r1, r2) => Math.abs(geom.rowToGy[r1] - targetGy) - Math.abs(geom.rowToGy[r2] - targetGy));
    const chosen = avail[0];
    usedHoles.add(holeKey(chosen, col));
    return { row: chosen, col, gy: geom.rowToGy[chosen], gx: col };
  }

  const wiresToRoute = [];
  const stripsByNet = new Map();
  for (const [st, info] of stripMap.entries()) {
    if (!stripsByNet.has(info.net)) stripsByNet.set(info.net, []);
    stripsByNet.get(info.net).push({ strip: st, side: info.side, col: info.col, board: info.board });
  }

  const usedRails = new Set();
  function pickRailForStrip(net, s) {
    const rails = meta.netToRails.get(net);
    if (!rails || !rails.length) return null;
    const sfx = s.board === 1 ? '2' : '';
    const sameBoard = rails.filter(r => (r.includes('2') ? '2' : '') === sfx);
    const pool = sameBoard.length ? sameBoard : rails;
    if (pool.length === 1) return pool[0];
    const prefPrefix = s.side === 'U' ? 'T' : 'B';
    return pool.find(r => r.startsWith(prefPrefix)) || pool[0];
  }

  for (const [net, stList] of stripsByNet.entries()) {
    if (meta.netToRails.has(net)) {
      for (const s of stList) {
        const rail = pickRailForStrip(net, s);
        if (!rail) continue;
        usedRails.add(rail);
        const sfx = s.board === 1 ? '2' : '';
        const h1 = pickFreeHole(s.strip, (rail.startsWith('T') ? 'a' : 'j') + sfx, s.col);
        const h2 = pickFreeHole(rail, rail, s.col);
        if (h1 && h2) wiresToRoute.push({ net, from: h1, to: h2, fromStrip: s.strip, toStrip: rail, kind: 'rail' });
      }
    } else if (stList.length > 1) {
      const inTree = [stList[0]];
      const rem = stList.slice(1);
      while (rem.length) {
        let bestI = 0, bestJ = 0, bestD = 1e9;
        for (let i = 0; i < inTree.length; i++) {
          for (let j = 0; j < rem.length; j++) {
            const d = Math.abs(inTree[i].col - rem[j].col) + (inTree[i].board !== rem[j].board ? 10 : (inTree[i].side === rem[j].side ? 0 : 4));
            if (d < bestD) { bestD = d; bestI = i; bestJ = j; }
          }
        }
        const a = inTree[bestI], b = rem.splice(bestJ, 1)[0];
        inTree.push(b);
        const sA = a.board === 1 ? '2' : '', sB = b.board === 1 ? '2' : '';
        const prefA = (a.board !== b.board ? (a.board === 0 ? 'j' : 'a') : (a.side === b.side ? (a.side === 'U' ? 'a' : 'j') : (a.side === 'U' ? 'e' : 'f'))) + sA;
        const prefB = (a.board !== b.board ? (b.board === 0 ? 'j' : 'a') : (a.side === b.side ? (a.side === 'U' ? 'a' : 'j') : (b.side === 'U' ? 'e' : 'f'))) + sB;
        const h1 = pickFreeHole(a.strip, prefA, b.col);
        const h2 = pickFreeHole(b.strip, prefB, a.col);
        if (h1 && h2) wiresToRoute.push({ net, from: h1, to: h2, fromStrip: a.strip, toStrip: b.strip, kind: 'sig' });
      }
    }
  }

  // Allocate an unused empty strip on board 0 if a bench instrument probes a net that has no board component yet
  function allocSpareStrip(net) {
    for (let c = minColBound; c <= maxColBound; c++) {
      for (const side of ['U', 'L']) {
        const st = side + c;
        if (!stripMap.has(st) && countFreeHoles(st) === 5) {
          const info = { net, side, col: c, board: 0, pins: [] };
          stripMap.set(st, info);
          stripsByNet.set(net, [{ strip: st, side, col: c, board: 0 }]);
          return st;
        }
      }
    }
    return null;
  }

  const benchInstruments = [];
  let topRailCol = 3, botRailCol = 3, b2RailCol = 3;
  for (const bp of benchParts) {
    const rawV = bp.pkg === 'BENCH_PSU' ? parsePsuVolts(bp.val) : 0;
    const isNegSupply = (bp.pkg === 'BENCH_PSU' && ((bp.pins[0].net === '0' && bp.pins[1].net === meta.veeNet) || (bp.pins[1].net === '0' && rawV < 0)));
    const is5VSupply = (bp.pkg === 'BENCH_PSU' && bp.pins[1].net === '0' && bp.pins[0].net === meta.v5Net && meta.v5Net !== meta.vccNet);
    if (isNegSupply) usedRails.add('B-');

    const probeHoles = [];
    const nearBase = bp.pkg === 'BENCH_SCOPE' ? Math.max(8, COLS - 7)
      : bp.pkg === 'METER_DMM' ? Math.max(6, COLS - 12)
      : bp.pkg === 'BENCH_ISRC' ? Math.round(COLS * 0.65) : null;

    bp.pins.forEach((pin, pIdx) => {
      const rails = meta.netToRails.get(pin.net);
      let st = null, h = null;

      if (rails && rails.length) {
        if (pin.net === '0') st = isNegSupply ? 'B-' : (is5VSupply && rails.includes('T2-') ? 'T2-' : 'T-');
        else if (is5VSupply && rails.includes('T2+')) st = 'T2+';
        else st = rails[0];
        usedRails.add(st);
        if (/^T2[+-]$/.test(st)) {
          const c = b2RailCol; b2RailCol += 2;
          h = pickFreeHole(st, st, c);
        } else if (/^T[+-]$/.test(st)) {
          const c = nearBase ? nearBase + pIdx * 2 : topRailCol;
          if (!nearBase) topRailCol += 2;
          h = pickFreeHole(st, st, c);
        } else {
          const c = botRailCol; botRailCol += 2;
          h = pickFreeHole(st, st, c);
        }
      } else {
        if (!stripsByNet.has(pin.net)) allocSpareStrip(pin.net);
        const cands = [...(stripsByNet.get(pin.net) || [])];
        const targetCol = nearBase || Math.round(COLS / 2);
        cands.sort((a, b) => {
          const fa = countFreeHoles(a.strip), fb = countFreeHoles(b.strip);
          if (fa !== fb) return fb - fa;
          if (a.board !== b.board) return a.board - b.board;
          return Math.abs(a.col - targetCol) - Math.abs(b.col - targetCol);
        });
        for (const cand of cands) {
          const isB2 = cand.strip.includes('2_');
          const picked = pickFreeHole(cand.strip, (cand.strip[0] === 'U' ? 'a' : 'j') + (isB2 ? '2' : ''), cand.col);
          if (picked) { st = cand.strip; h = picked; break; }
        }
      }
      probeHoles.push({ pin, strip: st, hole: h });
    });
    benchInstruments.push({ part: bp, probes: probeHoles, isNegSupply, is5VSupply });
  }

  let tieCol = 3;
  for (const [net, rails] of meta.netToRails.entries()) {
    const active = rails.filter(r => usedRails.has(r));
    if (active.length >= 2) {
      for (let i = 0; i < active.length - 1; i++) {
        const h1 = pickFreeHole(active[i], active[i], tieCol + i);
        const h2 = pickFreeHole(active[i + 1], active[i + 1], tieCol + i);
        if (h1 && h2) wiresToRoute.push({ net, from: h1, to: h2, fromStrip: active[i], toStrip: active[i + 1], kind: 'tie' });
      }
      tieCol += 2;
    }
  }

  // Pathfinder Negotiating A* router
  const histCost = new Map(), curOcc = new Map();
  const routedPaths = new Array(wiresToRoute.length).fill(null);

  function routeSingle(wIdx, w) {
    const start = { x: w.from.gx, y: w.from.gy };
    const goal = { x: w.to.gx, y: w.to.gy };
    if (start.x === goal.x && Math.abs(start.y - goal.y) <= 3 && w.kind === 'rail') return [start, goal];

    const keyOf = (x, y, dir) => `${x},${y},${dir}`;
    const dist = new Map(), prev = new Map();
    const pq = [{ f: Math.abs(goal.x - start.x) + Math.abs(goal.y - start.y), g: 0, x: start.x, y: start.y, dir: -1 }];
    dist.set(keyOf(start.x, start.y, -1), 0);
    const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 1], [0, -1, 1]];
    let endKey = null;

    while (pq.length) {
      let bi = 0;
      for (let i = 1; i < pq.length; i++) if (pq[i].f < pq[bi].f) bi = i;
      const cur = pq.splice(bi, 1)[0];
      const ck = keyOf(cur.x, cur.y, cur.dir);
      if (cur.g > (dist.get(ck) ?? 1e9)) continue;
      if (cur.x === goal.x && cur.y === goal.y) { endKey = ck; break; }

      for (const [dx, dy, ndir] of dirs) {
        const nx = cur.x + dx, ny = cur.y + dy;
        if (nx < 1 || nx > COLS || ny < 0 || ny > geom.maxGy) continue;
        let step = 1.0;
        if (cur.dir !== -1 && cur.dir !== ndir) step += 1.65;
        const ck2 = `${ny}:${nx}`;
        if (!(nx === goal.x && ny === goal.y)) {
          if (bodyObstacles.has(ck2)) step += 18.0;
          if ([2, 7, 12, 15, 18, 23, 28].includes(ny)) step -= 0.14;
          const occ = curOcc.get(ck2);
          const others = occ ? (occ.size - (occ.has(wIdx) ? 1 : 0)) : 0;
          if (others > 0) step += 7.5 * others + (histCost.get(ck2) || 0);
        }
        const ng = cur.g + Math.max(0.2, step);
        const nk = keyOf(nx, ny, ndir);
        if (ng < (dist.get(nk) ?? 1e9)) {
          dist.set(nk, ng);
          prev.set(nk, { x: cur.x, y: cur.y, key: ck });
          pq.push({ f: ng + Math.abs(goal.x - nx) + Math.abs(goal.y - ny), g: ng, x: nx, y: ny, dir: ndir });
        }
      }
    }

    if (!endKey) return [start, { x: start.x, y: goal.y }, goal];
    const pts = [];
    let k = endKey;
    const [gx, gy] = k.split(',').map(Number);
    pts.push({ x: gx, y: gy });
    while (prev.has(k)) { const p = prev.get(k); pts.push({ x: p.x, y: p.y }); k = p.key; }
    pts.reverse();
    const simp = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = simp[simp.length - 1], b = pts[i], c = pts[i + 1];
      if (!((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y))) simp.push(b);
    }
    if (pts.length > 1) simp.push(pts[pts.length - 1]);
    return simp;
  }

  function markPath(wIdx, pts, add) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = Math.sign(b.x - a.x), dy = Math.sign(b.y - a.y);
      let x = a.x, y = a.y;
      while (true) {
        const ck = `${y}:${x}`;
        if (!curOcc.has(ck)) curOcc.set(ck, new Set());
        if (add) curOcc.get(ck).add(wIdx); else curOcc.get(ck).delete(wIdx);
        if (x === b.x && y === b.y) break;
        x += dx; y += dy;
      }
    }
  }

  for (let pass = 0; pass < 7; pass++) {
    for (let i = 0; i < wiresToRoute.length; i++) {
      if (routedPaths[i]) markPath(i, routedPaths[i], false);
      const p = routeSingle(i, wiresToRoute[i]);
      routedPaths[i] = p;
      markPath(i, p, true);
    }
    let conflicts = 0;
    for (const [ck, s] of curOcc.entries()) {
      if (s.size > 1) { conflicts += s.size - 1; histCost.set(ck, (histCost.get(ck) || 0) + 5.5); }
    }
    if (conflicts === 0) break;
  }

  const routedWires = wiresToRoute.map((w, i) => ({
    ...w, id: 'W' + (i + 1), color: meta.colors[w.net] || '#eab308', path: routedPaths[i],
  }));

  const lvs = verifyLVS(placed, routedWires, benchInstruments, geom);
  const steps = buildSteps(placed, routedWires, benchInstruments, geom);
  const score = bestCost + routedWires.length * 14 + (lvs.ok ? 0 : 120000);
  return { placed, routedWires, benchInstruments, meta, stripMap, lvs, steps, score, geom, warnings, infos, tooSmall: false, empty: false };
}

/**
 * Main Pure Entrypoint:
 * @param {string} netlist - SPICE netlist from blackcatspice.html toNetlist() (may be '' when opts.logic is provided)
 * @param {object} [opts] - { board: 'auto'|'400'|'830'|'1660', seed: 1, logic: [{ref, type, val?, pins:[{name, net}]}] }
 */
export function layoutBreadboard(netlist, opts = {}) {
  const userBoard = opts.board || 'auto';
  const seed = Number.isInteger(opts.seed) ? opts.seed : 1;

  const rawParts = (Array.isArray(opts.logic) && opts.logic.length)
    ? parseLogicItems(opts.logic)
    : parseSpice(netlist);

  if (!rawParts.length) {
    const spec = BOARD_SPECS[userBoard] || BOARD_SPECS['400'];
    const geom = makeBoardGeom(spec);
    return {
      placed: [], routedWires: [], benchInstruments: [],
      meta: classifyNets([], spec.boards), stripMap: new Map(),
      lvs: { ok: true, opens: 0, shorts: 0, holeCollisions: 0, missingProbes: 0, outOfBounds: 0, openNets: [], shortPairs: [] },
      steps: [], score: 0, geom, warnings: [], infos: ['目前畫布上沒有可擺放的元件，請先放入元件並連線。'],
      tooSmall: false, recommendedBoard: null, empty: true,
    };
  }

  const spec = chooseBoardSpec(rawParts, userBoard);
  const geom = makeBoardGeom(spec);
  const minBoard = minRequiredBoard(rawParts);
  const sizeRank = { '400': 0, '830': 1, '1660': 2 };

  let best = null;
  for (let tries = 0; tries < 7; tries++) {
    for (let k = 0; k < 3; k++) {
      const r = autoPlaceAndRouteSingle(rawParts, geom, seed + tries * 19 + k * 29);
      if (!best || r.score < best.score) best = r;
    }
    if (best.lvs.ok) break;
  }

  if (!best.lvs.ok && spec.id !== '1660') {
    const rec = sizeRank[minBoard] > sizeRank[spec.id] ? minBoard : (spec.id === '400' ? '830' : '1660');
    best.tooSmall = true;
    best.recommendedBoard = rec;
  } else {
    best.recommendedBoard = null;
  }

  return best;
}
