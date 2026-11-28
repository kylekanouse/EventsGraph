// Splits text into lines of at most `numWords` words; shorter text is returned unchanged.
export const addNewLinesToWords = (text: string, numWords: number): string => {

  const words = text.trim().split(/\s+/)
  if (words.length <= numWords) { return text }

  const lines: string[] = []
  for (let i = 0; i < words.length; i += numWords) { lines.push(words.slice(i, i + numWords).join(' ')) }
  return lines.join('\n ')
}

export const normalize = (val: number, max: number, min: number): number => Math.max(0, Math.min(1, (val - min) / (max - min)))
