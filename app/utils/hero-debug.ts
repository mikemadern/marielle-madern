// TEMPORARY, only for the preview (not to be merged; this whole commit goes before the merge): a small log on the screen under ?videodebug=1 with the
// events of the header video, the outcomes of play() and the answer of the server to a Range request, so that a failure on a phone can be sent as a screenshot.
export function attachHeroDebug(video: HTMLVideoElement | null): (message: string) => void {
  const box = document.createElement('pre')
  box.setAttribute('aria-hidden', 'true')
  box.style.cssText =
    'position:fixed;inset:auto 0 0 0;z-index:99999;max-height:42vh;overflow:auto;margin:0;padding:6px;background:rgba(0,0,0,.82);color:#9f9;font:10px/1.3 ui-monospace,monospace;white-space:pre-wrap;word-break:break-all;pointer-events:none'
  document.body.append(box)
  const t0 = performance.now()
  const log = (message: string) => {
    box.textContent += `${((performance.now() - t0) / 1000).toFixed(2)}s ${message}\n`
    box.scrollTop = box.scrollHeight
  }
  log(`UA ${navigator.userAgent}`)
  fetch('/video/hero.mp4', { headers: { Range: 'bytes=0-1' } })
    .then(async (r) => {
      const bytes = (await r.arrayBuffer()).byteLength
      log(`Range bytes=0-1: status ${r.status}, content-range ${r.headers.get('content-range')}, accept-ranges ${r.headers.get('accept-ranges')}, bytes ${bytes}`)
    })
    .catch((e) => log(`Range probe failed: ${e}`))
  const state = (v: HTMLVideoElement) =>
    `[paused=${v.paused} ready=${v.readyState} net=${v.networkState} t=${v.currentTime.toFixed(2)}]`
  if (video) {
    for (const name of ['loadstart', 'loadedmetadata', 'canplay', 'play', 'playing', 'pause', 'waiting', 'stalled', 'error', 'emptied'])
      video.addEventListener(name, () => log(`event ${name} ${state(video)}${name === 'error' && video.error ? ` code ${video.error.code}` : ''}`))
  }
  return log
}
