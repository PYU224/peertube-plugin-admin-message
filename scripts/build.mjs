// Builds the server bundle (CommonJS, Node), the client bundles (ES modules, browser) and copies the CSS.
import { build } from 'esbuild'
import { cp, mkdir, rm } from 'node:fs/promises'

const watch = process.argv.includes('--watch')

await rm('dist', { recursive: true, force: true })
await mkdir('dist/assets', { recursive: true })

const common = {
  bundle: true,
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  logLevel: 'info',
  legalComments: 'none'
}

const configs = [
  {
    ...common,
    entryPoints: [ 'src/server/main.ts' ],
    outfile: 'dist/server/main.js',
    platform: 'node',
    format: 'cjs',
    target: 'node20'
  },
  {
    ...common,
    entryPoints: [
      'src/client/video-watch-client-plugin.ts',
      'src/client/common-client-plugin.ts',
      'src/client/admin-plugin-client-plugin.ts'
    ],
    outdir: 'dist/client',
    platform: 'browser',
    format: 'esm',
    target: [ 'es2020', 'chrome100', 'firefox100', 'safari15' ]
  }
]

if (watch) {
  const { context } = await import('esbuild')
  for (const config of configs) await (await context(config)).watch()
  console.log('Watching… (CSS changes need a restart)')
} else {
  await Promise.all(configs.map(config => build(config)))
}

await cp('src/assets/style.css', 'dist/assets/style.css')
