export function downloadBlob(fileName: string, data: Blob | string, mime = 'application/octet-stream') {
  const blob = typeof data === 'string' ? new Blob([data], { type: mime }) : data; const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = url; a.download = fileName; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export function downloadText(fileName: string, text: string, mime = 'text/plain;charset=utf-8') { downloadBlob(fileName, text, mime); }
