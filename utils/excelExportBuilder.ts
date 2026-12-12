import type { Group, Keyword } from '../types';

export interface ExcelExportInput {
  projectName: string;
  groups: Group[];
  keywords: Keyword[];
  mode: 'all' | 'enabled';
  includeBroadFreq: boolean;
  includeExactFreq: boolean;
}

export interface ExcelExportProgress {
  percent: number;
  message: string;
  stage: string;
  details: string;
}

export interface ExcelExportResult {
  buffer: ArrayBuffer;
  fileName: string;
  tabCount: number;
  groupCount: number;
  phraseCount: number;
}

interface ExportGroupBlock {
  group: Group;
  depth: number;
  startRow: number; // 1-based Excel row number (depth 0 & 1 -> Row 1; depth 2 -> Row 2; depth 3 -> Row 3; etc.)
  endRow: number;   // 1-based Excel last row number
  colIdx: number;   // 0-based Excel column index on its sheet
  items: Keyword[];
  broadSum: number;
  exactSum: number;
}

interface ExportSheetPlan {
  name: string;
  blocks: ExportGroupBlock[];
  totalCols: number;
  maxRow: number;
  phraseCount: number;
}

interface ZipEntry {
  nameBytes: Uint8Array;
  chunks: Uint8Array[];
  size: number;
  crc32: number;
  offset: number;
}

const EXCEL_MAX_COLS = 16384;
const TRASH_GROUP_NAME = 'Корзина';

const encoder = new TextEncoder();

// Precompute CRC32 lookup table once
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function updateCrc32(crc: number, bytes: Uint8Array): number {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// Strip invalid XML 1.0 control chars and unpaired UTF-16 surrogates, then escape XML entities
const INVALID_XML_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g;

function sanitizeXmlText(raw: unknown): string {
  const str = raw == null ? '' : String(raw);
  const noCtrl = str.replace(INVALID_XML_CHARS_RE, '');
  let hasLoneSurrogate = false;
  for (let i = 0; i < noCtrl.length; i++) {
    const code = noCtrl.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < noCtrl.length ? noCtrl.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        i++;
      } else {
        hasLoneSurrogate = true;
        break;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      hasLoneSurrogate = true;
      break;
    }
  }
  if (!hasLoneSurrogate) return noCtrl;

  let safe = '';
  for (let i = 0; i < noCtrl.length; i++) {
    const code = noCtrl.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < noCtrl.length ? noCtrl.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        safe += noCtrl[i] + noCtrl[i + 1];
        i++;
      }
    } else if (code < 0xdc00 || code > 0xdfff) {
      safe += noCtrl[i];
    }
  }
  return safe;
}

function sliceCodePoints(str: string, maxLen: number): string {
  const chars = Array.from(str);
  return chars.length <= maxLen ? str : chars.slice(0, maxLen).join('');
}

function sanitizeExportFileName(rawProjectName: unknown): string {
  const cleaned = sanitizeXmlText(rawProjectName)
    .replace(/[\x00-\x1F\x7F\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s_]+|[.\s]+$/g, '');

  const base = sliceCodePoints(cleaned || 'Семантика', 80).trim().replace(/[.\s]+$/g, '');
  return `${base || 'Семантика'}.xlsx`;
}

function escapeXml(raw: unknown): string {
  const cleaned = sanitizeXmlText(raw);
  let out = '';
  let lastIdx = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned.charCodeAt(i);
    let rep: string | null = null;
    if (ch === 38) rep = '&amp;';
    else if (ch === 60) rep = '&lt;';
    else if (ch === 62) rep = '&gt;';
    else if (ch === 34) rep = '&quot;';
    else if (ch === 39) rep = '&apos;';
    if (rep !== null) {
      if (i > lastIdx) out += cleaned.slice(lastIdx, i);
      out += rep;
      lastIdx = i + 1;
    }
  }
  if (lastIdx === 0) return cleaned;
  if (lastIdx < cleaned.length) out += cleaned.slice(lastIdx);
  return out;
}

function inlineStringCell(ref: string, styleIdx: number, rawText: unknown): string {
  const safeText = sanitizeXmlText(rawText);
  const escaped = escapeXml(safeText);
  const needsPreserve =
    safeText.length > 0 &&
    (safeText.charCodeAt(0) <= 32 || safeText.charCodeAt(safeText.length - 1) <= 32);
  const spaceAttr = needsPreserve ? ' xml:space="preserve"' : '';
  const styleAttr = styleIdx > 0 ? ` s="${styleIdx}"` : '';
  return `<c r="${ref}"${styleAttr} t="inlineStr"><is><t${spaceAttr}>${escaped}</t></is></c>`;
}

function makeColLetters(count: number): string[] {
  const result = new Array<string>(count);
  for (let c = 0; c < count; c++) {
    let temp = c;
    let letter = '';
    while (temp >= 0) {
      letter = String.fromCharCode((temp % 26) + 65) + letter;
      temp = Math.floor(temp / 26) - 1;
    }
    result[c] = letter;
  }
  return result;
}

function makeUniqueSheetName(rawName: unknown, usedLower: Set<string>): string {
  let base = sanitizeXmlText(rawName)
    .replace(/[\\/?*\[\]:]/g, ' ')
    .replace(/^'+|'+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!base || base.toLowerCase() === 'history') {
    base = 'Группа';
  }

  let candidate = sliceCodePoints(base, 31).replace(/^'+|'+$/g, '').trim() || 'Группа';
  if (!usedLower.has(candidate.toLowerCase())) {
    usedLower.add(candidate.toLowerCase());
    return candidate;
  }

  let counter = 2;
  while (true) {
    const suffix = ` (${counter})`;
    const maxBaseLen = Math.max(1, 31 - suffix.length);
    const trimmedBase = sliceCodePoints(base, maxBaseLen).replace(/^'+|'+$/g, '').trim() || 'Г';
    candidate = `${trimmedBase}${suffix}`;
    if (!usedLower.has(candidate.toLowerCase())) {
      usedLower.add(candidate.toLowerCase());
      return candidate;
    }
    counter++;
  }
}

function isGroupEnabled(g: Group): boolean {
  const raw = (g as any).enabled;
  return raw !== false && raw !== 'false' && raw !== 0 && (g as any).active !== false;
}

export function planExcelSheets(input: ExcelExportInput): {
  sheets: ExportSheetPlan[];
  totalGroups: number;
  totalPhrases: number;
} {
  const { groups, keywords, mode, includeBroadFreq, includeExactFreq } = input;

  const fullGroupMap = new Map<string, Group>();
  for (let i = 0; i < groups.length; i++) {
    fullGroupMap.set(groups[i].id, groups[i]);
  }

  const isOrphan = (g: Group): boolean => {
    let curr = g;
    const seen = new Set<string>([g.id]);
    while (curr.parentId) {
      if (seen.has(curr.parentId)) return true;
      seen.add(curr.parentId);
      const p = fullGroupMap.get(curr.parentId);
      if (!p) return true;
      curr = p;
    }
    return false;
  };

  const trashGrp = groups.find((g) => g.name === TRASH_GROUP_NAME);

  const regularGroups: Group[] = [];
  const regularSet = new Set<string>();
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (g.name === TRASH_GROUP_NAME) continue;
    if (isOrphan(g)) continue;
    if (mode === 'enabled' && !isGroupEnabled(g)) continue;
    regularGroups.push(g);
    regularSet.add(g.id);
  }

  // Build parent -> children map in exact project order
  const childrenMap = new Map<string, Group[]>();
  const rootGroups: Group[] = [];

  for (let i = 0; i < regularGroups.length; i++) {
    const g = regularGroups[i];
    if (g.parentId && regularSet.has(g.parentId)) {
      let arr = childrenMap.get(g.parentId);
      if (!arr) {
        arr = [];
        childrenMap.set(g.parentId, arr);
      }
      arr.push(g);
    } else {
      rootGroups.push(g);
    }
  }

  // Group all keywords by groupId in a single O(N) pass
  const keywordsByGroup = new Map<string, Keyword[]>();
  for (let i = 0; i < keywords.length; i++) {
    const k = keywords[i];
    if (k.isNegative || !k.groupId) continue;

    if (k.status === 'trash' || (trashGrp && k.groupId === trashGrp.id)) {
      if (mode === 'all' && trashGrp) {
        let list = keywordsByGroup.get(trashGrp.id);
        if (!list) {
          list = [];
          keywordsByGroup.set(trashGrp.id, list);
        }
        list.push(k);
      }
      continue;
    }

    if (!regularSet.has(k.groupId)) continue;
    let list = keywordsByGroup.get(k.groupId);
    if (!list) {
      list = [];
      keywordsByGroup.set(k.groupId, list);
    }
    list.push(k);
  }

  const hasFreqCols = includeBroadFreq || includeExactFreq;
  const sumRowOffset = hasFreqCols ? 1 : 0;
  const colsPerGroup = 1 + (includeBroadFreq ? 1 : 0) + (includeExactFreq ? 1 : 0);
  const usedSheetNamesLower = new Set<string>();
  const sheets: ExportSheetPlan[] = [];
  let totalGroups = 0;
  let totalPhrases = 0;

  const appendSubtreeAsSheet = (rootGroup: Group, isTrashRoot: boolean) => {
    // Collect nodes in DFS pre-order: root (depth 0) -> subgroups (depth 1) -> sub-subgroups (depth 2) -> ...
    const orderedNodes: { group: Group; depth: number; items: Keyword[] }[] = [];
    if (isTrashRoot) {
      orderedNodes.push({
        group: rootGroup,
        depth: 0,
        items: keywordsByGroup.get(rootGroup.id) || [],
      });
    } else {
      const stack: { group: Group; depth: number }[] = [{ group: rootGroup, depth: 0 }];
      const visited = new Set<string>();
      while (stack.length > 0) {
        const current = stack.pop()!;
        if (visited.has(current.group.id)) continue;
        visited.add(current.group.id);
        orderedNodes.push({
          group: current.group,
          depth: current.depth,
          items: keywordsByGroup.get(current.group.id) || [],
        });
        const children = childrenMap.get(current.group.id);
        if (children && children.length > 0) {
          for (let i = children.length - 1; i >= 0; i--) {
            stack.push({ group: children[i], depth: current.depth + 1 });
          }
        }
      }
    }

    // Split across tabs only if a single root exceeds Excel's 16,384 column limit
    let chunkStart = 0;
    let partIndex = 1;
    const maxGroupsPerSheet = Math.max(1, Math.floor(EXCEL_MAX_COLS / colsPerGroup));

    while (chunkStart < orderedNodes.length) {
      const slice = orderedNodes.slice(chunkStart, chunkStart + maxGroupsPerSheet);
      const rawTabName = partIndex === 1 ? rootGroup.name : `${rootGroup.name} (${partIndex})`;
      const sheetName = makeUniqueSheetName(rawTabName, usedSheetNamesLower);

      const blocks: ExportGroupBlock[] = [];
      let currentCol = 0;
      let maxRow = 1;
      let sheetPhrases = 0;

      for (let i = 0; i < slice.length; i++) {
        const node = slice[i];
        // Root (depth 0) and direct subgroups (depth 1) start on Row 1;
        // Sub-subgroups (depth 2) start on Row 2; depth 3 on Row 3; etc.
        const startRow = node.depth <= 1 ? 1 : node.depth;
        const endRow = startRow + sumRowOffset + node.items.length;
        if (endRow > maxRow) maxRow = endRow;
        sheetPhrases += node.items.length;

        let broadSum = 0;
        let exactSum = 0;
        if (hasFreqCols) {
          for (let k = 0; k < node.items.length; k++) {
            const item = node.items[k];
            if (!item) continue;
            if (typeof item.frequency === 'number' && Number.isFinite(item.frequency)) {
              broadSum += item.frequency;
            }
            if (typeof item.exactFrequency === 'number' && Number.isFinite(item.exactFrequency)) {
              exactSum += item.exactFrequency;
            }
          }
          broadSum = Math.round(broadSum * 1e6) / 1e6;
          exactSum = Math.round(exactSum * 1e6) / 1e6;
        }

        blocks.push({
          group: node.group,
          depth: node.depth,
          startRow,
          endRow,
          colIdx: currentCol,
          items: node.items,
          broadSum,
          exactSum,
        });
        currentCol += colsPerGroup;
      }

      totalGroups += blocks.length;
      totalPhrases += sheetPhrases;

      sheets.push({
        name: sheetName,
        blocks,
        totalCols: Math.max(1, currentCol),
        maxRow: Math.max(1, maxRow),
        phraseCount: sheetPhrases,
      });

      chunkStart += maxGroupsPerSheet;
      partIndex++;
    }
  };

  for (let i = 0; i < rootGroups.length; i++) {
    appendSubtreeAsSheet(rootGroups[i], false);
  }

  if (mode === 'all' && trashGrp) {
    appendSubtreeAsSheet(trashGrp, true);
  }

  return { sheets, totalGroups, totalPhrases };
}

function buildContentTypesXml(sheetCount: number): string {
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
  ];
  for (let i = 1; i <= sheetCount; i++) {
    parts.push(
      `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    );
  }
  parts.push('</Types>');
  return parts.join('');
}

function buildRootRelsXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>'
  );
}

function buildWorkbookRelsXml(sheetCount: number): string {
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
  ];
  for (let i = 1; i <= sheetCount; i++) {
    parts.push(
      `<Relationship Id="rId${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i}.xml"/>`
    );
  }
  parts.push(
    `<Relationship Id="rId${sheetCount + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
  );
  parts.push('</Relationships>');
  return parts.join('');
}

function buildWorkbookXml(sheets: ExportSheetPlan[]): string {
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '<sheets>',
  ];
  for (let i = 0; i < sheets.length; i++) {
    parts.push(
      `<sheet name="${escapeXml(sheets[i].name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    );
  }
  parts.push('</sheets><calcPr fullCalcOnLoad="1"/></workbook>');
  return parts.join('');
}

function buildStylesXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="3">' +
    '<font><sz val="11"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFF0000"/><name val="Calibri"/></font>' +
    '</fonts>' +
    '<fills count="5">' +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="4">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
    '<xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
    '<xf numFmtId="0" fontId="2" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
    '</cellXfs>' +
    '</styleSheet>'
  );
}

function createEntryFromString(name: string, xml: string): ZipEntry {
  const bytes = encoder.encode(xml);
  return {
    nameBytes: encoder.encode(name),
    chunks: [bytes],
    size: bytes.length,
    crc32: updateCrc32(0, bytes),
    offset: 0,
  };
}

function writeUint16LE(buf: Uint8Array, offset: number, val: number) {
  buf[offset] = val & 0xff;
  buf[offset + 1] = (val >>> 8) & 0xff;
}

function writeUint32LE(buf: Uint8Array, offset: number, val: number) {
  buf[offset] = val & 0xff;
  buf[offset + 1] = (val >>> 8) & 0xff;
  buf[offset + 2] = (val >>> 16) & 0xff;
  buf[offset + 3] = (val >>> 24) & 0xff;
}

const yieldTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function buildXlsxFromExportData(
  input: ExcelExportInput,
  onProgress?: (progress: ExcelExportProgress) => void,
  shouldCancel?: () => boolean,
  yieldBetweenSteps = false
): Promise<ExcelExportResult> {
  const emit = (progress: ExcelExportProgress) => {
    if (onProgress) onProgress(progress);
  };

  emit({
    percent: 4,
    message: 'Анализ иерархии групп и фраз...',
    stage: 'Этап 1 из 4: Индексация структуры',
    details: `${input.groups.length.toLocaleString()} групп, ${input.keywords.length.toLocaleString()} записей`,
  });
  if (yieldBetweenSteps) await yieldTick();
  if (shouldCancel?.()) throw new Error('CANCELLED');

  const { sheets, totalGroups, totalPhrases } = planExcelSheets(input);
  if (sheets.length === 0) {
    throw new Error('EMPTY_EXPORT');
  }

  const totalCellsEstimate = totalPhrases + totalGroups;
  emit({
    percent: 12,
    message: `Подготовлено вкладок: ${sheets.length} (${totalGroups.toLocaleString()} групп)`,
    stage: 'Этап 1 из 4: Разметка листов Excel',
    details: `Всего фраз к выгрузке: ${totalPhrases.toLocaleString()}`,
  });
  if (yieldBetweenSteps) await yieldTick();
  if (shouldCancel?.()) throw new Error('CANCELLED');

  const entries: ZipEntry[] = [];
  entries.push(createEntryFromString('[Content_Types].xml', buildContentTypesXml(sheets.length)));
  entries.push(createEntryFromString('_rels/.rels', buildRootRelsXml()));
  entries.push(createEntryFromString('xl/_rels/workbook.xml.rels', buildWorkbookRelsXml(sheets.length)));
  entries.push(createEntryFromString('xl/workbook.xml', buildWorkbookXml(sheets)));
  entries.push(createEntryFromString('xl/styles.xml', buildStylesXml()));

  // Precompute max column letters once across all sheets
  let globalMaxCols = 1;
  for (let i = 0; i < sheets.length; i++) {
    if (sheets[i].totalCols > globalMaxCols) globalMaxCols = sheets[i].totalCols;
  }
  const colLetters = makeColLetters(globalMaxCols);

  const { includeBroadFreq, includeExactFreq } = input;
  const hasFreqCols = includeBroadFreq || includeExactFreq;
  const sumRowOffset = hasFreqCols ? 1 : 0;
  const colsPerGroup = 1 + (includeBroadFreq ? 1 : 0) + (includeExactFreq ? 1 : 0);

  let processedWorkUnits = 0;
  const totalWorkUnits = Math.max(1, totalCellsEstimate);
  let lastProgressEmitTime = Date.now();

  // Stage 2 (12% -> 76%): Stream row-major XML chunks per sheet
  for (let sIdx = 0; sIdx < sheets.length; sIdx++) {
    if (shouldCancel?.()) throw new Error('CANCELLED');

    const sheet = sheets[sIdx];
    const blocks = sheet.blocks;

    // Group blocks by their startRow for O(1) lookup as row increases
    const startingByRow = new Map<number, ExportGroupBlock[]>();
    for (let b = 0; b < blocks.length; b++) {
      const blk = blocks[b];
      let arr = startingByRow.get(blk.startRow);
      if (!arr) {
        arr = [];
        startingByRow.set(blk.startRow, arr);
      }
      arr.push(blk);
    }

    const sheetChunks: Uint8Array[] = [];
    let sheetSize = 0;
    let sheetCrc = 0;

    const pushXml = (str: string) => {
      const bytes = encoder.encode(str);
      sheetChunks.push(bytes);
      sheetSize += bytes.length;
      sheetCrc = updateCrc32(sheetCrc, bytes);
    };

    const refEnd = `${colLetters[sheet.totalCols - 1]}${sheet.maxRow}`;
    const headerParts: string[] = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
      `<dimension ref="A1:${refEnd}"/>`,
      '<sheetViews><sheetView workbookViewId="0"/></sheetViews>',
      '<sheetFormatPr defaultRowHeight="15"/>',
      '<cols>',
    ];

    for (let b = 0; b < blocks.length; b++) {
      const blk = blocks[b];
      const safeGroupName = sanitizeXmlText(blk.group?.name || 'Группа');
      const baseW = Math.min(52, Math.max(safeGroupName.length + 4, 20));
      const c1 = blk.colIdx + 1;
      headerParts.push(`<col min="${c1}" max="${c1}" width="${baseW}" customWidth="1"/>`);
      if (includeBroadFreq && includeExactFreq) {
        headerParts.push(`<col min="${c1 + 1}" max="${c1 + 1}" width="14" customWidth="1"/>`);
        headerParts.push(`<col min="${c1 + 2}" max="${c1 + 2}" width="18" customWidth="1"/>`);
      } else if (includeBroadFreq) {
        headerParts.push(`<col min="${c1 + 1}" max="${c1 + 1}" width="14" customWidth="1"/>`);
      } else if (includeExactFreq) {
        headerParts.push(`<col min="${c1 + 1}" max="${c1 + 1}" width="18" customWidth="1"/>`);
      }
    }
    headerParts.push('</cols><sheetData>');
    pushXml(headerParts.join(''));

    // Active blocks currently overlapping row `r`, always sorted by colIdx ascending
    let activeBlocks: ExportGroupBlock[] = [];
    let rowBuffer: string[] = [];
    let bufferedCellCount = 0;

    for (let r = 1; r <= sheet.maxRow; r++) {
      const newlyStarting = startingByRow.get(r);
      if (newlyStarting && newlyStarting.length > 0) {
        for (let i = 0; i < newlyStarting.length; i++) {
          activeBlocks.push(newlyStarting[i]);
        }
        if (activeBlocks.length > 1) {
          activeBlocks.sort((a, b) => a.colIdx - b.colIdx);
        }
      }

      if (activeBlocks.length === 0) {
        // Skip empty gap rows if all prior groups finished and deeper groups haven't started yet
        continue;
      }

      rowBuffer.push(`<row r="${r}">`);
      let anyEndedThisRow = false;

      for (let a = 0; a < activeBlocks.length; a++) {
        const blk = activeBlocks[a];
        const col = blk.colIdx;
        const colLetter = colLetters[col];

        if (r === blk.startRow) {
          // Header row for this group (Row 1 for depth 0/1, Row 2 for depth 2, Row 3 for depth 3...)
          const headerStyle = blk.depth <= 1 ? 1 : 2;
          const safeGroupName = sanitizeXmlText(blk.group?.name || 'Группа') || 'Группа';
          rowBuffer.push(inlineStringCell(`${colLetter}${r}`, headerStyle, safeGroupName));
          if (includeBroadFreq) {
            rowBuffer.push(inlineStringCell(`${colLetters[col + 1]}${r}`, headerStyle, 'Частотность'));
          }
          if (includeExactFreq) {
            const exactIdx = col + (includeBroadFreq ? 2 : 1);
            rowBuffer.push(inlineStringCell(`${colLetters[exactIdx]}${r}`, headerStyle, 'Точная частотность'));
          }
          bufferedCellCount += colsPerGroup;
          processedWorkUnits++;
        } else if (hasFreqCols && r === blk.startRow + 1) {
          // Summary row right below header: empty phrase cell, yellow/red bold SUM in frequency column(s)
          const firstDataRow = blk.startRow + 2;
          const lastDataRow = blk.startRow + 1 + blk.items.length;
          if (includeBroadFreq) {
            const broadLetter = colLetters[col + 1];
            const broadRef = `${broadLetter}${r}`;
            if (blk.items.length > 0) {
              rowBuffer.push(
                `<c r="${broadRef}" s="3"><f>SUM(${broadLetter}${firstDataRow}:${broadLetter}${lastDataRow})</f><v>${blk.broadSum}</v></c>`
              );
            } else {
              rowBuffer.push(`<c r="${broadRef}" s="3"><v>0</v></c>`);
            }
            bufferedCellCount++;
          }
          if (includeExactFreq) {
            const exactIdx = col + (includeBroadFreq ? 2 : 1);
            const exactLetter = colLetters[exactIdx];
            const exactRef = `${exactLetter}${r}`;
            if (blk.items.length > 0) {
              rowBuffer.push(
                `<c r="${exactRef}" s="3"><f>SUM(${exactLetter}${firstDataRow}:${exactLetter}${lastDataRow})</f><v>${blk.exactSum}</v></c>`
              );
            } else {
              rowBuffer.push(`<c r="${exactRef}" s="3"><v>0</v></c>`);
            }
            bufferedCellCount++;
          }
        } else {
          // Keyword data row
          const itemIdx = r - blk.startRow - 1 - sumRowOffset;
          const item = blk.items[itemIdx];
          if (item) {
            rowBuffer.push(inlineStringCell(`${colLetter}${r}`, 0, item.text ?? ''));
            if (includeBroadFreq && typeof item.frequency === 'number' && Number.isFinite(item.frequency)) {
              rowBuffer.push(`<c r="${colLetters[col + 1]}${r}"><v>${item.frequency}</v></c>`);
            }
            if (includeExactFreq && typeof item.exactFrequency === 'number' && Number.isFinite(item.exactFrequency)) {
              const exactIdx = col + (includeBroadFreq ? 2 : 1);
              rowBuffer.push(`<c r="${colLetters[exactIdx]}${r}"><v>${item.exactFrequency}</v></c>`);
            }
            bufferedCellCount++;
            processedWorkUnits++;
          }
        }

        if (r >= blk.endRow) {
          anyEndedThisRow = true;
        }
      }

      rowBuffer.push('</row>');

      if (anyEndedThisRow) {
        const nextActive: ExportGroupBlock[] = [];
        for (let a = 0; a < activeBlocks.length; a++) {
          if (activeBlocks[a].endRow > r) {
            nextActive.push(activeBlocks[a]);
          }
        }
        activeBlocks = nextActive;
      }

      if (bufferedCellCount >= 2500 || rowBuffer.length >= 4000) {
        pushXml(rowBuffer.join(''));
        rowBuffer = [];
        bufferedCellCount = 0;

        const now = Date.now();
        if (now - lastProgressEmitTime >= 45) {
          lastProgressEmitTime = now;
          const pct = Math.min(75, Math.round(12 + (processedWorkUnits / totalWorkUnits) * 63));
          emit({
            percent: pct,
            message: `Вкладка ${sIdx + 1} из ${sheets.length}: «${sheet.name}»...`,
            stage: `Этап 2 из 4: Формирование XML листов (${sIdx + 1}/${sheets.length})`,
            details: `Строка ${r.toLocaleString()} из ${sheet.maxRow.toLocaleString()} · Записано ${processedWorkUnits.toLocaleString()} из ${totalWorkUnits.toLocaleString()}`,
          });
          if (yieldBetweenSteps) await yieldTick();
        }
      }
    }

    if (rowBuffer.length > 0) {
      pushXml(rowBuffer.join(''));
      rowBuffer = [];
    }

    pushXml('</sheetData></worksheet>');

    entries.push({
      nameBytes: encoder.encode(`xl/worksheets/sheet${sIdx + 1}.xml`),
      chunks: sheetChunks,
      size: sheetSize,
      crc32: sheetCrc,
      offset: 0,
    });

    const pctAfterSheet = Math.min(76, Math.round(12 + (processedWorkUnits / totalWorkUnits) * 64));
    emit({
      percent: pctAfterSheet,
      message: `Лист ${sIdx + 1} из ${sheets.length} «${sheet.name}» сформирован`,
      stage: `Этап 2 из 4: Формирование XML листов (${sIdx + 1}/${sheets.length})`,
      details: `${sheet.blocks.length.toLocaleString()} групп · ${sheet.phraseCount.toLocaleString()} фраз`,
    });
    if (yieldBetweenSteps) await yieldTick();
  }

  if (shouldCancel?.()) throw new Error('CANCELLED');

  // Stage 3 (76% -> 96%): Assemble ZIP binary buffer (STORE method = zero compression delay)
  const nowDate = new Date();
  const dosTime =
    ((nowDate.getHours() & 0x1f) << 11) |
    ((nowDate.getMinutes() & 0x3f) << 5) |
    ((nowDate.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, nowDate.getFullYear()) - 1980) & 0x7f) << 9) |
    (((nowDate.getMonth() + 1) & 0x0f) << 5) |
    (nowDate.getDate() & 0x1f);

  let centralDirSize = 0;
  let runningOffset = 0;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    entry.offset = runningOffset;
    runningOffset += 30 + entry.nameBytes.length + entry.size;
    centralDirSize += 46 + entry.nameBytes.length;
  }

  const totalZipBytes = runningOffset + centralDirSize + 22;
  const outputBuffer = new Uint8Array(totalZipBytes);
  let cursor = 0;

  let copiedBytes = 0;
  let lastZipEmitTime = Date.now();

  for (let i = 0; i < entries.length; i++) {
    if (shouldCancel?.()) throw new Error('CANCELLED');

    const entry = entries[i];
    const nameLen = entry.nameBytes.length;

    // Local File Header (30 bytes + filename)
    writeUint32LE(outputBuffer, cursor, 0x04034b50);
    writeUint16LE(outputBuffer, cursor + 4, 20);      // Version needed
    writeUint16LE(outputBuffer, cursor + 6, 0x0800);  // UTF-8 filename flag
    writeUint16LE(outputBuffer, cursor + 8, 0);       // Method 0 (STORE)
    writeUint16LE(outputBuffer, cursor + 10, dosTime);
    writeUint16LE(outputBuffer, cursor + 12, dosDate);
    writeUint32LE(outputBuffer, cursor + 14, entry.crc32);
    writeUint32LE(outputBuffer, cursor + 18, entry.size);
    writeUint32LE(outputBuffer, cursor + 22, entry.size);
    writeUint16LE(outputBuffer, cursor + 26, nameLen);
    writeUint16LE(outputBuffer, cursor + 28, 0);
    outputBuffer.set(entry.nameBytes, cursor + 30);
    cursor += 30 + nameLen;

    for (let c = 0; c < entry.chunks.length; c++) {
      const chunk = entry.chunks[c];
      outputBuffer.set(chunk, cursor);
      cursor += chunk.length;
      copiedBytes += chunk.length;

      if ((c & 31) === 0) {
        const now = Date.now();
        if (now - lastZipEmitTime >= 45) {
          lastZipEmitTime = now;
          const pct = Math.min(95, Math.round(76 + (copiedBytes / Math.max(1, totalZipBytes)) * 19));
          const mbDone = (copiedBytes / (1024 * 1024)).toFixed(1);
          const mbTotal = Math.max(0.1, totalZipBytes / (1024 * 1024)).toFixed(1);
          emit({
            percent: pct,
            message: `Упаковка архива .xlsx (${i + 1}/${entries.length} файлов)...`,
            stage: `Этап 3 из 4: Сборка ZIP-контейнера (${pct}%)`,
            details: `Записано ${mbDone} из ${mbTotal} МБ`,
          });
          if (yieldBetweenSteps) await yieldTick();
        }
      }
    }
    // Free chunk references eagerly while packing
    entry.chunks = [];
  }

  emit({
    percent: 96,
    message: 'Запись оглавления и проверка структуры файла...',
    stage: 'Этап 3 из 4: Запись каталога ZIP',
    details: `${entries.length} внутренних файлов XML`,
  });
  if (yieldBetweenSteps) await yieldTick();

  const cdStartOffset = cursor;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const nameLen = entry.nameBytes.length;

    // Central Directory Header (46 bytes + filename)
    writeUint32LE(outputBuffer, cursor, 0x02014b50);
    writeUint16LE(outputBuffer, cursor + 4, 20);      // Version made by
    writeUint16LE(outputBuffer, cursor + 6, 20);      // Version needed
    writeUint16LE(outputBuffer, cursor + 8, 0x0800);  // UTF-8 filename flag
    writeUint16LE(outputBuffer, cursor + 10, 0);      // Method 0 (STORE)
    writeUint16LE(outputBuffer, cursor + 12, dosTime);
    writeUint16LE(outputBuffer, cursor + 14, dosDate);
    writeUint32LE(outputBuffer, cursor + 16, entry.crc32);
    writeUint32LE(outputBuffer, cursor + 20, entry.size);
    writeUint32LE(outputBuffer, cursor + 24, entry.size);
    writeUint16LE(outputBuffer, cursor + 28, nameLen);
    writeUint16LE(outputBuffer, cursor + 30, 0);      // Extra len
    writeUint16LE(outputBuffer, cursor + 32, 0);      // Comment len
    writeUint16LE(outputBuffer, cursor + 34, 0);      // Disk start
    writeUint16LE(outputBuffer, cursor + 36, 0);      // Internal attrs
    writeUint32LE(outputBuffer, cursor + 38, 0);      // External attrs
    writeUint32LE(outputBuffer, cursor + 42, entry.offset);
    outputBuffer.set(entry.nameBytes, cursor + 46);
    cursor += 46 + nameLen;
  }

  // End of Central Directory Record (22 bytes)
  writeUint32LE(outputBuffer, cursor, 0x06054b50);
  writeUint16LE(outputBuffer, cursor + 4, 0);
  writeUint16LE(outputBuffer, cursor + 6, 0);
  writeUint16LE(outputBuffer, cursor + 8, entries.length);
  writeUint16LE(outputBuffer, cursor + 10, entries.length);
  writeUint32LE(outputBuffer, cursor + 12, centralDirSize);
  writeUint32LE(outputBuffer, cursor + 16, cdStartOffset);
  writeUint16LE(outputBuffer, cursor + 20, 0);

  const fileName = sanitizeExportFileName(input.projectName);

  emit({
    percent: 98,
    message: 'Передача файла в браузер...',
    stage: 'Этап 4 из 4: Создание Blob для скачивания',
    details: `${fileName} (${(totalZipBytes / (1024 * 1024)).toFixed(2)} МБ)`,
  });

  return {
    buffer: outputBuffer.buffer,
    fileName,
    tabCount: sheets.length,
    groupCount: totalGroups,
    phraseCount: totalPhrases,
  };
}
