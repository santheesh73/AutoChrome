import { replyText, type Turn } from '../shared/transcript'

export function transcriptRows(turns: Turn[]) {
  return turns.map(turn => [turn.role === 'user' ? 'You' : 'Spidy', turn.text || replyText(turn) || turn.error?.message || ''])
}

export function reportRows(turns: Turn[]) {
  const rows = transcriptRows(turns)
  const last = rows.findLast(row => row[0] === 'Spidy')?.[1] ?? ''
  const lines = last.split('\n').map(line => line.trim())
  const divider = lines.findIndex(line => /^\|?\s*:?-{3,}:?\s*\|[\s|:-]+$/.test(line))
  if (divider < 1) return [['Speaker', 'Message'], ...rows]
  const cells = (line: string) => line.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(value => value.trim().replaceAll('\\|', '|'))
  const table = [cells(lines[divider - 1])]
  for (const line of lines.slice(divider + 1)) {
    if (!line.includes('|')) break
    table.push(cells(line))
  }
  return table
}

export function csv(rows: string[][]) {
  return '\ufeff' + rows.map(row => row.map(value => {
    const safe = /^\s*[=+@-]/.test(value) ? "'" + value : value
    return '"' + safe.replaceAll('"', '""') + '"'
  }).join(',')).join('\r\n')
}

export async function downloadReport(format: 'CSV' | 'Excel' | 'PDF', turns: Turn[]) {
  const rows = reportRows(turns)
  let file: Blob
  if (format === 'Excel') {
    const { default: Excel } = await import('exceljs')
    const workbook = new Excel.Workbook()
    const sheet = workbook.addWorksheet('Spidy', { views: [{ state: 'frozen', ySplit: 1 }] })
    sheet.addRows(rows)
    sheet.columns.forEach(column => {
      column.width = Math.min(70, Math.max(15, ...Array.from(column.values ?? []).map(value => String(value ?? '').length + 2)))
      column.alignment = { wrapText: true, vertical: 'top' }
    })
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFBE123C' } }
    file = new Blob([await workbook.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  } else if (format === 'PDF') {
    const [{ default: pdf }, { default: fonts }] = await Promise.all([import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts')])
    pdf.addVirtualFileSystem(fonts)
    file = await pdf.createPdf({
      content: [
        { text: 'Spidy', fontSize: 22, bold: true, color: '#be123c' },
        ...transcriptRows(turns).flatMap(([speaker, text]) => [
          { text: speaker, bold: true, margin: [0, 15, 0, 4] },
          { text, fontSize: 11, lineHeight: 1.3 },
        ]),
      ],
    }).getBlob()
  } else {
    file = new Blob([csv(rows)], { type: 'text/csv;charset=utf-8' })
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = 'Spidy-' + new Date().toISOString().slice(0, 10) + '.' + (format === 'Excel' ? 'xlsx' : format.toLowerCase())
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
