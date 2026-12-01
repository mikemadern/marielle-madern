// "4:21" wordt "PT4M21S", de vorm die schema.org voor een duur vraagt.
export function isoDuration(duration: string): string {
  const [minutes, seconds] = duration.split(':').map(Number)
  return `PT${minutes}M${seconds}S`
}
