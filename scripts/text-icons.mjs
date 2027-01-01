// Writes every Lucide icon for use inside answers. Run it after updating Lucide:
//   node scripts/text-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../node_modules/${path}`, import.meta.url), 'utf8')
const icons = JSON.parse(read('lucide-static/icon-nodes.json'))

// Models often know an icon by its former name, such as "check-circle".
const files = read('lucide-react/dist/esm/dynamicIconImports.mjs').matchAll(/"([a-z0-9-]+)": \(\) => import\('\.\/icons\/([a-z0-9-]+)\.mjs'\)/g)
const formerNames = Object.fromEntries([...files].flatMap(([, name, file]) => (!icons[name] && icons[file] ? [[name, file]] : [])))

writeFileSync(new URL('../src/renderer/src/text-icons.json', import.meta.url), `${JSON.stringify({ icons, formerNames })}\n`)
console.log(`${Object.keys(icons).length} icons, ${Object.keys(formerNames).length} former names`)
