// "4:21" becomes "PT4M21S", the form that schema.org asks for a duration.
export function isoDuration(duration: string): string {
  const [minutes, seconds] = duration.split(':').map(Number)
  return `PT${minutes}M${seconds}S`
}
