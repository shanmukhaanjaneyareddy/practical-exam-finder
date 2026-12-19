import * as XLSX from 'xlsx';

/**
 * Checks ONLY characters 3, 4, and 5 (0-indexed: slice(2, 5)).
 * - "251397170030"  -> "139" -> Raja Degree College
 * - "261391234567"  -> "139" -> Raja Degree College
 * - "2508071650139" -> "080" -> Aditya Degree College
 */
export function getCollegeName(hallTicket) {
  const cleanHT = String(hallTicket || '').trim();
  if (cleanHT.length >= 5 && cleanHT.slice(2, 5) === '139') {
    return 'Raja Degree College';
  }
  return 'Aditya Degree College';
}

export function formatSubjectDisplay(shortForm, fullFormsMap = {}) {
  const sf = String(shortForm || '').trim();
  const ff = String(fullFormsMap[sf] || '').trim();
  return ff ? `${ff} (${sf})` : sf;
}

function romanToInt(roman) {
  const map = { I: 1, V: 5, X: 10, L: 50, C: 100 };
  let total = 0;
  const s = roman.toUpperCase();
  for (let i = 0; i < s.length; i++) {
    const curr = map[s[i]] || 0;
    const next = map[s[i + 1]] || 0;
    total += curr < next ? -curr : curr;
  }
  return total || null;
}

function formatBatch(raw) {
  if (!raw) return 'Batch 1';
  const str = String(raw).trim();
  const romanMatch = str.match(/^(?:B(?:ATCH)?[\s\-_]*)?([IVX]+)$/i);
  if (romanMatch) {
    const num = romanToInt(romanMatch[1]);
    if (num) return `Batch ${num} (${str.toUpperCase()})`;
  }
  const numMatch = str.match(/^(?:B(?:ATCH)?[\s\-_]*)?(\d+)$/i);
  if (numMatch) return `Batch ${numMatch[1]}`;
  return str;
}

function normalizeGroupName(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (/BCA\s*\(\s*D\.?S\.?\s*\)/.test(s)) return 'BCA (Data Science)';
  if (/BCA/.test(s)) return 'BCA';
  if (/B\.?COM/.test(s)) return 'B.Com';
  if (/CHEM/.test(s)) return 'B.Sc (Chemistry)';
  if (/MATH/.test(s)) return 'B.Sc (Maths)';
  if (/\bDS\b|DATA\s*SCIENCE/.test(s)) return 'B.Sc (Data Science)';
  if (/\bCS\b|COMPUTER\s*SCIENCE/.test(s)) return 'B.Sc (Computer Science)';
  if (/\bAI\b|ARTIFICIAL\s*INTELLIGENCE/.test(s)) return 'B.Sc (Artificial Intelligence)';
  return String(raw || 'General').trim();
}

function parseExcelDate(val) {
  if (!val) return { display: '—', timestamp: 0 };
  if (val instanceof Date && !isNaN(val)) {
    return {
      display: val.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      timestamp: val.getTime()
    };
  }
  if (typeof val === 'number' && val > 20000 && val < 80000) {
    const d = new Date(Math.floor(val - 25569) * 86400 * 1000);
    return {
      display: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      timestamp: d.getTime()
    };
  }
  const str = String(val).trim();
  const dmy = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
  if (dmy) {
    const day = parseInt(dmy[1], 10);
    const month = parseInt(dmy[2], 10) - 1;
    let year = parseInt(dmy[3], 10);
    if (year < 100) year += 2000;
    const d = new Date(year, month, day);
    return {
      display: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      timestamp: d.getTime()
    };
  }
  const parsed = Date.parse(str);
  if (!isNaN(parsed)) {
    const d = new Date(parsed);
    return {
      display: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      timestamp: d.getTime()
    };
  }
  return { display: str, timestamp: 0 };
}

function expandSingleRange(startStr, endStr) {
  let s = startStr.replace(/\D/g, '');
  let e = endStr.replace(/\D/g, '');
  if (!s) return [];
  if (!e) return [s];

  if (s.length === 13 && s.startsWith('2508071722')) s = '250807172' + s.slice(10);
  if (s.length === 13 && s.startsWith('25080740100')) s = '2508074010' + s.slice(11);

  let fullEnd = e;
  if (e.length < s.length) fullEnd = s.slice(0, s.length - e.length) + e;
  else if (e.length === 4 && s.length === 12) fullEnd = s.slice(0, 8) + e;

  const startNum = BigInt(s);
  const endNum = BigInt(fullEnd);
  const out = [];
  if (endNum >= startNum && (endNum - startNum) <= 500n) {
    for (let n = startNum; n <= endNum; n++) {
      out.push(n.toString().padStart(s.length, '0'));
    }
  } else {
    out.push(s);
  }
  return out;
}

function extractAllHallTickets(text) {
  const cleaned = String(text || '').replace(/\(\s*\d+\s*\)/g, ' ');
  const hts = [];
  const rangeRegex = /(\d{10,13})\s*[-–]\s*(\d{2,13})/g;
  let match;
  let lastEndPrefix = null;
  while ((match = rangeRegex.exec(cleaned)) !== null) {
    const expanded = expandSingleRange(match[1], match[2]);
    hts.push(...expanded);
    if (expanded.length) lastEndPrefix = expanded[0].slice(0, expanded[0].length - 3);
  }
  if (lastEndPrefix) {
    const shortRegex = /,\s*(\d{2,4})\s*[-–]\s*(\d{2,4})/g;
    let sm;
    while ((sm = shortRegex.exec(cleaned)) !== null) {
      hts.push(...expandSingleRange(lastEndPrefix + sm[1].padStart(3, '0'), sm[2]));
    }
  }
  return [...new Set(hts)];
}

export async function parseWorkbookFile(file, customTitle = '') {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const records = [];
  let title = customTitle.trim();
  let maxTimestamp = 0;

  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    if (!rows.length) return;

    const hasRegCol = rows.slice(0, 8).some(r => r.some(c => /reg\s*no|hall\s*ticket/i.test(String(c))));

    if (hasRegCol) {
      let currentGroup = normalizeGroupName(sheetName);
      let cols = { date: 0, time: 1, subject: 2, batch: -1, reg: 3 };
      for (let r = 0; r < rows.length; r++) {
        const row = rows[r];
        if (!row || row.every(c => String(c).trim() === '')) continue;
        const rowJoined = row.map(c => String(c).trim()).filter(Boolean).join(' ');
        const lowerRow = row.map(c => String(c).toLowerCase().trim());

        const dIdx = lowerRow.findIndex(c => c === 'date');
        const tIdx = lowerRow.findIndex(c => c.includes('time'));
        if (dIdx !== -1 && tIdx !== -1) {
          cols = {
            date: dIdx,
            time: tIdx,
            subject: lowerRow.findIndex(c => c.includes('subject') || c.includes('practical')),
            batch: lowerRow.findIndex(c => c.includes('batch')),
            reg: lowerRow.findIndex(c => c.includes('reg') || c.includes('hall') || c.includes('ht'))
          };
          continue;
        }
        if (row.filter(c => String(c).trim() !== '').length === 1 && /B\.?SC|B\.?COM|BCA/i.test(rowJoined)) {
          currentGroup = normalizeGroupName(rowJoined);
          continue;
        }
        const regText = cols.reg !== -1 ? String(row[cols.reg] || '').trim() : '';
        if (!regText || !/\d{10,}/.test(regText)) continue;
        const hts = extractAllHallTickets(regText);
        if (!hts.length) continue;

        const parsedDate = parseExcelDate(row[cols.date]);
        if (parsedDate.timestamp > maxTimestamp) maxTimestamp = parsedDate.timestamp;

        const subjectShort = cols.subject !== -1 && row[cols.subject] ? String(row[cols.subject]).trim() : 'Practical';
        const batchVal = cols.batch !== -1 && row[cols.batch] ? formatBatch(row[cols.batch]) : 'Batch 1';
        let rowGroup = currentGroup;
        if (/BCA\s*\(\s*D\.?S\.?\s*\)/i.test(regText)) rowGroup = 'BCA (Data Science)';
        else if (/BCA/i.test(regText)) rowGroup = 'BCA';

        hts.forEach(ht => {
          records.push({
            ht,
            student_group: rowGroup,
            subject_short: subjectShort,
            exam_date: parsedDate.display,
            exam_timestamp: parsedDate.timestamp,
            exam_time: row[cols.time] ? String(row[cols.time]).trim() : '—',
            batch: batchVal,
            sheet_name: sheetName
          });
        });
      }
    } else {
      const headerRowIdx = rows.findIndex(r => r.some(c => String(c).toUpperCase().trim() === 'DATE'));
      if (headerRowIdx === -1) return;
      const headers = rows[headerRowIdx].map(c => String(c).replace(/\s+/g, ' ').trim());
      const dateCol = headers.findIndex(h => h.toUpperCase() === 'DATE');
      const timeCol = headers.findIndex(h => h.toUpperCase() === 'TIME');

      if (!title) {
        const topLines = [];
        for (let r = 0; r < headerRowIdx; r++) {
          const line = rows[r].map(c => String(c).trim()).filter(Boolean).join(' ');
          if (line) topLines.push(line);
        }
        title = topLines.join(' - ');
      }

      let lastDate = { display: '—', timestamp: 0 };
      for (let r = headerRowIdx + 1; r < rows.length; r++) {
        const row = rows[r];
        if (!row) continue;
        if (row[dateCol]) {
          const p = parseExcelDate(row[dateCol]);
          if (p.display !== '—') lastDate = p;
        }
        const timeVal = row[timeCol] ? String(row[timeCol]).replace(/\s+/g, ' ').trim() : '—';

        for (let c = 0; c < row.length; c++) {
          if (c === dateCol || c === timeCol) continue;
          const cellText = String(row[c] || '').trim();
          if (!cellText || !/\d{10,}/.test(cellText)) continue;
          const hts = extractAllHallTickets(cellText);
          if (!hts.length) continue;

          const beforeHT = cellText.split(/\d{10,}/)[0].replace(/\s+/g, ' ').trim();
          const batchMatch = beforeHT.match(/\b(B[\s\-_]*[IVX0-9]+)\b/i);
          const batch = batchMatch ? formatBatch(batchMatch[1]) : 'Batch 1';
          const cleanMeta = beforeHT.replace(/\b(B[\s\-_]*[IVX0-9]+)\b/i, '').replace(/,\s*$/, '').trim();
          const parts = cleanMeta.split(',').map(p => p.trim()).filter(Boolean);

          const group = normalizeGroupName(parts[0] || headers[c]);
          const subjectShort = parts.length >= 2 ? parts.slice(1).join(', ') : (headers[c] || 'Practical');

          if (lastDate.timestamp > maxTimestamp) maxTimestamp = lastDate.timestamp;
          hts.forEach(ht => {
            records.push({
              ht,
              student_group: group,
              subject_short: subjectShort,
              exam_date: lastDate.display,
              exam_timestamp: lastDate.timestamp,
              exam_time: timeVal,
              batch,
              sheet_name: sheetName
            });
          });
        }
      }
    }
  });

  const uniqueSubjects = [...new Set(records.map(r => r.subject_short))].sort();
  return {
    fileName: file.name,
    title: title || file.name.replace(/\.(xlsx|xls|csv)$/i, ''),
    maxTimestamp,
    latestDateDisplay: maxTimestamp
      ? new Date(maxTimestamp).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
      : 'Unknown',
    records,
    uniqueSubjects
  };
}