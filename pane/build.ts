// Bundles src/main.ts and the shared modules it imports into dist/inbox-pane.js, the program `node` runs in a terminal,
// and into tern/inbox-pane.js, the copy the Tern plugin runs, since `tern plugin install` copies only tern/. Both are
// committed, since a person runs them from a checkout with no build.
//
//   bun build.ts          writes dist/inbox-pane.js and tern/inbox-pane.js
//   bun build.ts --check  exits 1 when they do not match the sources
//
// Bun's bundler writes different output for the same sources in different Bun versions, so the build runs the Bun
// that package.json pins as a platform package in devDependencies, whichever Bun started it.

import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const outputs = [join(here, 'dist', 'inbox-pane.js'), join(here, 'tern', 'inbox-pane.js')]
const isCheck = process.argv[2] === '--check'

const { devDependencies } = (await Bun.file(join(here, 'package.json')).json()) as {
  devDependencies: Record<string, string>
}
const pinnedBun = Object.entries(devDependencies).find(([name]) => name.startsWith('@oven/bun-'))![1]
if (Bun.version !== pinnedBun) {
  const platformPackage = `@oven/bun-${process.platform}-${process.arch === 'arm64' ? 'aarch64' : process.arch}`
  const installed = join(here, 'node_modules', platformPackage)
  const installedVersion = await Bun.file(join(installed, 'package.json'))
    .json()
    .then((p: { version: string }) => p.version)
    .catch(() => null)
  if (!(platformPackage in devDependencies) || installedVersion !== pinnedBun) {
    console.error(
      `Bun ${pinnedBun} for ${process.platform} ${process.arch} is not installed in pane/node_modules. Run: bun install --cwd ${here} --frozen-lockfile --ignore-scripts`,
    )
    process.exit(1)
  }
  const pinned = Bun.spawnSync([join(installed, 'bin', 'bun'), ...process.argv.slice(1)], {
    stdio: ['inherit', 'inherit', 'inherit'],
  })
  process.exit(pinned.exitCode ?? 1)
}

// The bundle's source-path comments are relative to the working folder.
process.chdir(here)

const result = await Bun.build({
  entrypoints: [join(here, 'src', 'main.ts')],
  target: 'node',
  format: 'esm',
  banner: `#!/usr/bin/env node\n// Built by pane/build.ts with Bun ${Bun.version} from pane/src and hooks/. Do not edit.`,
})
if (!result.success) {
  for (const log of result.logs) console.error(String(log))
  process.exit(1)
}
const bundle = await result.outputs[0]!.text()

if (isCheck) {
  const stale: string[] = []
  for (const path of outputs) {
    const current = await Bun.file(path)
      .text()
      .catch(() => null)
    if (current !== bundle) stale.push(relative(join(here, '..'), path))
  }
  if (stale.length > 0) {
    console.error(`Out of date: ${stale.join(', ')}. Run: npm --prefix ${here} run build`)
    process.exit(1)
  }
} else {
  for (const path of outputs) await Bun.write(path, bundle)
}
