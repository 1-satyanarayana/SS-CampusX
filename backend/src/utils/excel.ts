import * as XLSX from 'xlsx';

export function parseExcelBuffer(buffer: Buffer): Array<Record<string, string>> {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];
  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  return rows.map((row) => {
    const normalized: Record<string, string> = {};
    for (const [k, v] of Object.entries(row)) {
      normalized[k.trim()] = String(v ?? '').trim();
    }
    return normalized;
  });
}

/** Build a single-sheet `.xlsx` buffer from normalized row objects. */
export function buildExcelBuffer(
  rows: Array<Record<string, unknown>>,
  sheetName = 'Sheet1'
): Buffer {
  return buildMultiSheetExcelBuffer([{ name: sheetName, rows }]);
}

/** Build a multi-sheet `.xlsx` workbook buffer, preserving safe Excel sheet names. */
export function buildMultiSheetExcelBuffer(
  sheets: Array<{ name: string; rows: Array<Record<string, unknown>> }>
): Buffer {
  const workbook = XLSX.utils.book_new();
  for (const { name, rows } of sheets) {
    const safeRows = rows.length > 0 ? rows : [{ Info: 'No records' }];
    const worksheet = XLSX.utils.json_to_sheet(safeRows);
    const cleanName = name.replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Sheet';
    XLSX.utils.book_append_sheet(workbook, worksheet, cleanName);
  }
  return Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
}
