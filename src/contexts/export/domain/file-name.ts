const MAX_NAME_CODE_POINTS = 100;

export function exportFileName(title: string, ext: 'png' | 'svg' | 'md' | 'opml'): string {
  // String iteration counts code points. Cc covers C0, DEL and C1.
  let name = '';
  let count = 0;
  for (const char of title) {
    name += /[/\\:*?"<>|\p{Cc}]/u.test(char) ? '_' : char;
    count++;
    if (count === MAX_NAME_CODE_POINTS) break;
  }
  return (name || 'mindsprout') + '.' + ext;
}
