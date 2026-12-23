/** Display mixed-script OCR without visually reversing dates or numeric units. */
export function OcrLine({ text }: { text: string }) {
  const runs = text.split(/([A-Za-z0-9\u0660-\u0669][A-Za-z0-9\u0660-\u0669 .:/+%\-]*)/g);
  return <span dir="auto" className="whitespace-pre-wrap break-words">{runs.map((run, index) => index % 2 === 1 ? <bdi key={index} dir="ltr">{run}</bdi> : run)}</span>;
}
