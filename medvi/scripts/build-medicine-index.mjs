// Builds data/medicine_index.json.gz from the open Indian Medicine Dataset
// (MIT licence, https://github.com/junioralive/indian-medicine-dataset).
//
//   node scripts/build-medicine-index.mjs path/to/indian_medicine_data.csv
//
// The 31 MB CSV is NOT committed; the small generated index is. The index maps
// a brand (and brand + strength) to its active ingredients so the browser can
// check combination medicines such as Combiflam (ibuprofen + paracetamol).
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const csvPath = process.argv[2];
if (!csvPath) { console.error('Usage: node scripts/build-medicine-index.mjs <csv>'); process.exit(1); }

// Minimal RFC 4180 parser (quoted fields, escaped quotes, newlines in quotes).
function parseCsv(text) {
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// One vocabulary for ingredient names, shared with data/interactions.json.
const SALT_WORDS = /\b(hydrochloride|hcl|sodium|potassium|maleate|besylate|besilate|succinate|tartrate|sulphate|sulfate|mesylate|fumarate|dihydrate|trihydrate|monohydrate|dipropionate|diethylamine|axetil|medoxomil|trometamol|tromethamine|pivoxil|proxetil|acetate|oxalate|erbumine)\b/g;
const SYNONYMS = {
  amoxycillin: 'amoxicillin', 'paracetamol/acetaminophen': 'paracetamol', acetaminophen: 'paracetamol',
  'acetylsalicylic acid': 'aspirin', 'mefenamic acid': 'mefenamic acid', 'glimepride': 'glimepiride',
  'isosorbide-5-mononitrate': 'isosorbide mononitrate', 'glyceryl trinitrate': 'nitroglycerin',
  'nitroglycerine': 'nitroglycerin', 'cetrizine': 'cetirizine', 'levocetrizine': 'levocetirizine',
  thyroxine: 'levothyroxine', 'lithium carbonate': 'lithium', rabeprazol: 'rabeprazole', 'ofloxacin ': 'ofloxacin', 'metronidazol': 'metronidazole', 'nimesulid': 'nimesulide',
};
function ingredient(raw) {
  let s = (raw || '').replace(/\([^)]*\)/g, ' ').toLowerCase().replace(SALT_WORDS, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (/\b(ferrous|ferric|iron)\b/.test(s)) return 'iron';
  if (s.startsWith('calcium')) return 'calcium';
  if (s.startsWith('magnesium')) return 'magnesium';
  if (s.startsWith('aluminium') || s.startsWith('aluminum')) return 'aluminium hydroxide';
  return SYNONYMS[s] ?? s;
}
const key = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

const [header, ...data] = parseCsv(readFileSync(csvPath, 'utf8'));
const col = name => header.indexOf(name);
const iName = col('name'), iC1 = col('short_composition1'), iC2 = col('short_composition2');
if (iName < 0 || iC1 < 0 || iC2 < 0) throw new Error('Unexpected CSV columns: ' + header.join(','));

const families = new Map(); // key -> Map(composition string -> count)
const bump = (k, comp) => {
  let m = families.get(k); if (!m) families.set(k, m = new Map());
  m.set(comp, (m.get(comp) || 0) + 1);
};
for (const r of data) {
  const name = (r[iName] || '').trim();
  const comp = [...new Set([ingredient(r[iC1]), ingredient(r[iC2])].filter(Boolean))].sort().join('|');
  if (!name || !comp) continue;
  const words = name.split(/\s+/);
  const fam = key(words[0]);
  if (!fam) continue;
  bump(fam, comp);
  const num = words.slice(1).find(w => /^\d+(\.\d+)?$/.test(w));
  if (num) bump(`${fam} ${num}`, comp);
}

const dominant = m => {
  const total = [...m.values()].reduce((a, b) => a + b, 0);
  const [comp, n] = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
  return n / total >= 0.8 ? comp : null;
};
const salts = [], saltId = new Map();
const idOf = s => { if (!saltId.has(s)) { saltId.set(s, salts.length); salts.push(s); } return saltId.get(s); };
const brands = {};
let ambiguous = 0;
for (const [k, m] of families) {
  const comp = dominant(m);
  if (!comp) { ambiguous++; continue; }
  if (k.includes(' ')) {
    // A brand + strength entry is only needed when it differs from the brand alone.
    const famComp = families.get(k.split(' ')[0]) && dominant(families.get(k.split(' ')[0]));
    if (famComp === comp) continue;
  }
  brands[k] = comp.split('|').map(idOf).join(',');
}
const index = {
  v: 1,
  source: 'Indian Medicine Dataset by JuniorAlive (MIT), https://github.com/junioralive/indian-medicine-dataset',
  salts,
  // "2,7" = ingredient ids joined; looked up as "brand strength" first, then "brand".
  brands,
};
const json = JSON.stringify(index);
const gz = gzipSync(json, { level: 9 });
writeFileSync(path.join(root, 'data/medicine_index.json.gz'), gz);
console.log(`rows ${data.length}, brand keys ${Object.keys(brands).length}, ambiguous skipped ${ambiguous}, ingredients ${salts.length}`);
console.log(`json ${(json.length / 1e6).toFixed(2)} MB, gzip ${(gz.length / 1e6).toFixed(2)} MB`);
