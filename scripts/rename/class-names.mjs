// Guard for the steps that must not rename any class (every step except the CSS step): compares the class names that two builds use,
// and fails when they differ by anything but the pairs that the step is allowed to rename. The names are read in HTML (class
// attributes and <style>) and in the selectors of the CSS files, from the files as they are: nothing is translated, so a
// translation that is wrong in the same way on both sides cannot hide a change (which is how a codemod that renamed nine classes
// was not caught by a comparison that translated the old output with the codemod's own list).
// Usage: node scripts/rename/class-names.mjs <old dir> <new dir> [--allow old=new,old=new]
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const filesOf = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? filesOf(full) : [full]
  })

// Class names in the selectors of a CSS text (comments and strings do not count)
export function selectorClasses(css) {
  const clean = css
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, ' ')
  const found = new Set()
  for (const m of clean.matchAll(/([^{};]+)\{/g)) {
    if (/^\s*@/.test(m[1])) continue
    for (const c of m[1].matchAll(/(?<!\d)\.([a-zA-Z_][\w-]*)/g)) found.add(c[1])
  }
  return found
}

// Class names that a built site uses: the class attributes of the HTML, the <style> of the HTML and the CSS files
export function classNamesOf(dir) {
  const names = new Set()
  for (const file of filesOf(dir)) {
    if (file.endsWith('.html')) {
      const html = readFileSync(file, 'utf8')
      for (const m of html.matchAll(/\sclass="([^"]*)"/g))
        for (const t of m[1].split(/\s+/).filter(Boolean)) names.add(t)
      for (const m of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g))
        for (const c of selectorClasses(m[1])) names.add(c)
    } else if (file.endsWith('.css'))
      for (const c of selectorClasses(readFileSync(file, 'utf8'))) names.add(c)
  }
  return names
}

// What differs: the names that only the old build has (and are not allowed to go) and the names that only the new build has
export function classDifferences(oldNames, newNames, allow = {}) {
  const translated = new Set([...oldNames].map((n) => allow[n] ?? n))
  return {
    removed: [...translated].filter((n) => !newNames.has(n)).sort(),
    added: [...newNames].filter((n) => !translated.has(n)).sort(),
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--allow')
  const allow =
    at === -1
      ? {}
      : Object.fromEntries(
          args
            .splice(at, 2)[1]
            .split(',')
            .filter(Boolean)
            .map((p) => p.split('=')),
        )
  const [oldDir, newDir] = args
  if (!oldDir || !newDir) {
    console.error(
      'Usage: node scripts/rename/class-names.mjs <old dir> <new dir> [--allow old=new,old=new]',
    )
    process.exit(2)
  }
  const oldNames = classNamesOf(oldDir)
  const newNames = classNamesOf(newDir)
  const { removed, added } = classDifferences(oldNames, newNames, allow)
  console.log(
    `classes: ${oldNames.size} in the old build, ${newNames.size} in the new; allowed renames: ${Object.keys(allow).length}; missing in the new: ${removed.length}, new: ${added.length}`,
  )
  for (const n of removed) console.log(`  missing in the new build: ${n}`)
  for (const n of added) console.log(`  only in the new build: ${n}`)
  process.exit(removed.length || added.length ? 1 : 0)
}
