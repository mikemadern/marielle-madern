// The Apple Music link of a track: https://music.apple.com/nl/album/<name>/<album id>?i=<track id>. Only this form: the host and the path
// are fixed and ?i= makes the link open the track itself instead of the album. Used by the build check (scripts/check.mjs).
export const APPLE_MUSIC_LINK = /^https:\/\/music\.apple\.com\/nl\/album\/[a-z0-9-]+\/\d+\?i=\d+$/
