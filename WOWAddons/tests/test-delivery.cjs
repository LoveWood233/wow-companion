// Read-only Windows release check. Requires Node 24, desktop workspace dependencies and ffprobe.
// Run node WOWAddons/tests/test-delivery.cjs. Add --installer to check the final EXE and SHA-256 file.
const assert = require('node:assert/strict')
const { execFile } = require('node:child_process')
const { createHash } = require('node:crypto')
const { closeSync, createReadStream, lstatSync, openSync, readdirSync, readFileSync, readSync } = require('node:fs')
const { createRequire } = require('node:module')
const { join, normalize, resolve } = require('node:path')
const { promisify } = require('node:util')

const addons = resolve(__dirname, '..')
const root = resolve(addons, '..')
const app = join(root, 'wow-companion/apps/stage-tamagotchi')
const desktop = createRequire(join(app, 'package.json'))
const { parse } = desktop('valibot')
const asar = createRequire(desktop.resolve('electron-builder'))('@electron/asar')
const { companionReleaseVersion: version } = desktop('./src/shared/product-version.ts')
const { companionBridgeFiles, companionReleaseSchema } = desktop('./src/shared/wow-delivery.ts')
const { localUpdateManifestSchema } = desktop('./src/shared/wow-local-update.ts')
const { files: actions } = desktop('./src/shared/dsh-pet-actions.json')
const target = join(app, 'dist-portable-' + version, 'win-unpacked')
const privatePaths = /(?:^|\/)(?:local storage|indexeddb|session storage|\.wow-companion)(?:\/|$)|(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|\.pnpmrc|\.yarnrc(?:\.yml)?|app-config\.json|bridge-config[^/]*\.json|cookies|id_rsa|id_ed25519|[^/]+\.(?:log|p12|pfx|sqlite|sqlite3|db))$/i
const oldProfile = /migrate-profile|--source-closed|["']\.[a-z0-9]+-wow-companion["']|@proj-[\w-]+[^\n]{0,20}stage-tamagotchi/i
const run = promisify(execFile)

function checkPath(name) {
  if (name !== 'data/retail-portals/retail-portals.sqlite3')
    assert(!privatePaths.test(name), 'Unexpected profile or configuration path: ' + name)
  assert(!oldProfile.test(name), 'Obsolete profile path: ' + name)
}

function inventory(directory, files, prefix = '') {
  assert(lstatSync(directory).isDirectory(), 'Expected a regular directory: ' + directory)
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const name = prefix + entry.name
    checkPath(name)
    if (entry.isDirectory()) {
      inventory(join(directory, entry.name), files, name + '/')
    } else {
      assert(entry.isFile(), 'Unexpected link or special entry: ' + name)
      files.add(name)
    }
  }
}

async function digest(file) {
  const hash = createHash('sha256')
  for await (const block of createReadStream(file))
    hash.update(block)
  return hash.digest('hex')
}

async function verifyInventory() {
  const actual = new Set()
  inventory(target, actual)
  actual.delete('wow-companion-update.json')
  const update = parse(localUpdateManifestSchema, JSON.parse(readFileSync(join(target, 'wow-companion-update.json'))))
  const release = parse(companionReleaseSchema, JSON.parse(readFileSync(join(target, 'resources/wow-companion-release.json'))))
  for (const manifest of [update, release]) {
    assert.equal(manifest.releaseVersion, version)
    assert.equal(manifest.appVersion, version)
  }
  const files = new Map(update.files.map(file => [file.path, file]))
  assert.deepEqual(actual, new Set(files.keys()), 'Update manifest does not match the unpacked directory')
  for (const file of update.files) {
    const path = join(target, file.path)
    assert.equal(lstatSync(path).size, file.bytes, file.path)
    assert.equal(await digest(path), file.sha256, file.path)
  }
  const resources = [...actual].filter(name => /^resources\/wow-companion-(addons|bridge|python)\//.test(name))
  assert.deepEqual(new Set(resources), new Set(release.files.map(file => 'resources/' + file.path)))
  for (const file of release.files) {
    const path = 'resources/' + file.path
    assert.deepEqual(files.get(path), { ...file, path }, path)
  }
  console.log('PASS: ' + version + ', ' + files.size + ' update hashes, ' + resources.length + ' release hashes')
  return { files, release }
}

async function verifySources(files, release) {
  for (const [deployed, input] of Object.entries({
    'data/retail-portals/retail-portals.sqlite3': 'data/retail-portals/retail-portals.sqlite3',
    'Start-WoWCompanion.cmd': 'packaging/Start-WoWCompanion.cmd',
    '先读我.txt': 'packaging/portable-readme.txt',
    '使用说明.html': 'packaging/portable-guide.html',
  })) {
    assert.equal(files.get(deployed)?.sha256, await digest(join(addons, input)), deployed)
  }
  for (const file of ['先读我.txt', '使用说明.html'])
    assert(readFileSync(join(target, file), 'utf8').includes('WoWCompanion-' + version + '-windows-x64-setup.exe'), file)
  for (const file of readdirSync(join(app, 'resources/wow-companion-python'))) {
    const path = 'resources/wow-companion-python/' + file
    assert.equal(files.get(path)?.sha256, await digest(join(app, path)), path)
  }
  const sources = new Map()
  for (const [game, name] of Object.entries({ retail: 'WoWMapCompanion', forever: 'WoWForeverCompanion', macro: 'WoWMacroImport' })) {
    const folder = join(addons, name)
    const toc = readFileSync(join(folder, name + '.toc'), 'utf8')
    if (game !== 'macro')
      assert.equal(toc.match(/^## Version:\s*(\S+)/m)?.[1], release.addons[game], name)
    for (const file of readdirSync(folder).filter(file => /\.(lua|toc)$/.test(file) || file === 'README.md')) {
      const path = name + '/' + file
      sources.set('AddOns/' + path, join(folder, file))
      if (game !== 'macro' && file !== 'README.md')
        sources.set('resources/wow-companion-addons/' + path, join(folder, file))
    }
  }
  for (const file of companionBridgeFiles)
    sources.set('resources/wow-companion-bridge/' + file, join(addons, 'WoWCompanionBridge', file))
  const server = readFileSync(join(addons, 'WoWCompanionBridge/server.py'), 'utf8')
  assert.equal(server.match(/^VERSION\s*=\s*["']([^"']+)/m)?.[1], release.bridgeVersion)
  const deployed = [...files.keys()].filter(name => /^(AddOns|resources\/wow-companion-(addons|bridge))\//.test(name))
  assert.deepEqual(new Set(deployed), new Set(sources.keys()))
  for (const [path, source] of sources)
    assert.equal(files.get(path).sha256, await digest(source), 'Source differs: ' + path)
  console.log('PASS: ' + deployed.length + ' addon/bridge files match sources, including ' + companionBridgeFiles.length + ' bridge files')
}

function verifyArchiveHashes(archive, files) {
  const { header, headerSize } = asar.getRawHeader(archive)
  const fd = openSync(archive, 'r')
  const buffer = Buffer.allocUnsafe(1024 * 1024)
  let count = 0
  let packedSize = 0
  // Read all entries through one file descriptor. ASAR offsets start after the size pickle and the header.
  function hashEntry(entry) {
    const offset = 8 + headerSize + Number(entry.offset)
    const hash = createHash('sha256')
    for (let read = 0; read < entry.size;) {
      const bytes = readSync(fd, buffer, 0, Math.min(entry.size - read, buffer.length), offset + read)
      assert(bytes > 0, 'Unexpected end of ASAR data')
      hash.update(buffer.subarray(0, bytes))
      read += bytes
    }
    packedSize += entry.size
    return hash.digest('hex')
  }
  function checkDirectory(directory, prefix = '') {
    for (const [part, entry] of Object.entries(directory.files)) {
      assert(part && !/[\\/:]/.test(part) && !/^\.\.?$/.test(part), 'Invalid ASAR path component')
      const name = prefix + part
      if (entry.files) {
        checkDirectory(entry, name + '/')
        continue
      }
      checkPath(name)
      assert.equal(entry.integrity?.algorithm, 'SHA256', 'Missing ASAR digest: ' + name)
      const actual = entry.unpacked
        ? files.get('resources/app.asar.unpacked/' + name)?.sha256
        : hashEntry(entry)
      assert.equal(actual, entry.integrity.hash, 'ASAR digest mismatch: ' + name)
      if (/^(out|resources)\//.test(name))
        assert.equal(actual, createHash('sha256').update(readFileSync(join(app, name))).digest('hex'), 'Stale build: ' + name)
      count++
    }
  }
  try {
    checkDirectory(header)
    assert.equal(8 + headerSize + packedSize, files.get('resources/app.asar').bytes, 'Unexpected ASAR payload size')
  } finally {
    closeSync(fd)
  }
  console.log('PASS: ' + count + ' internal ASAR hashes including unpacked files')
}

function verifyLauncherAndArchive(files) {
  assert.match(readFileSync(join(root, 'Start-WoWCompanion.cmd'), 'utf8'), /call "%~dp0WOWAddons\\Start-WoWCompanion\.cmd" %\*/i)
  assert.match(readFileSync(join(addons, 'Start-WoWCompanion.cmd'), 'utf8'), /-File "%~dp0Start-WoWCompanion\.ps1"/i)
  const launcher = readFileSync(join(addons, 'Start-WoWCompanion.ps1'), 'utf8')
  assert.equal(launcher.match(/\$packagedVersion = '([^']+)'/)?.[1], version)
  assert(launcher.includes('dist-portable-$packagedVersion\\win-unpacked\\wow-companion.exe'))
  assert(!oldProfile.test(launcher), 'Launcher still detects obsolete profiles')
  const archive = join(target, 'resources/app.asar')
  verifyArchiveHashes(archive, files)
  const read = path => asar.extractFile(archive, normalize(path)).toString('utf8')
  const metadata = JSON.parse(read('package.json'))
  assert.equal(metadata.version, version)
  assert.equal(metadata.main, 'out/main/index.js')
  const statistics = JSON.parse(read('resources/wow-statistics.json'))
  assert(Object.keys(statistics).length === 1 && statistics.endpoint === '', 'Unexpected default statistics configuration')
  assert.equal(read('resources/wow-companion-release.json'), readFileSync(join(target, 'resources/wow-companion-release.json'), 'utf8'))
  const names = asar.listPackage(archive).map(name => name.replaceAll('\\', '/').replace(/^\//, ''))
  for (const name of names) {
    if (name.startsWith('out/main/') && name.endsWith('.js'))
      assert(!oldProfile.test(read(name)), 'Obsolete profile detection in ' + name)
  }
  for (const file of [metadata.main, 'out/preload/index.mjs', 'out/renderer/index.html', 'resources/wow-companion.ico'])
    assert(names.includes(file), file)
  console.log('PASS: launchers, package version, empty statistics endpoint and ' + names.length + ' ASAR paths')
}

async function verifyVideos(files) {
  const classes = ['战士', '猎人', '法师', '盗贼', '圣骑士', '术士', '牧师', '德鲁伊', '萨满']
  const prefix = 'resources/wow-class-videos-webm/'
  assert.equal(actions.length, 114)
  assert.equal(new Set(actions).size, 114)
  const expected = classes.flatMap(name => actions.map(file => name + '/' + file))
  const videos = [...files.keys()].filter(name => name.startsWith(prefix)).map(name => name.slice(prefix.length))
  assert.deepEqual(new Set(videos), new Set(expected))
  async function worker() {
    for (let name = videos.pop(); name; name = videos.pop()) {
      assert.equal(files.get(prefix + name).sha256, await digest(join(root, 'assets/video-webm', name)), name)
      const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
        'stream=codec_name,width,height:stream_tags=alpha_mode:format=duration', '-of', 'json',
        join(target, prefix, name)], { windowsHide: true, timeout: 15000 })
      const { streams, format } = JSON.parse(stdout)
      const video = streams[0]
      assert(video?.codec_name === 'vp9' && video.tags?.alpha_mode === '1', 'Expected transparent VP9: ' + name)
      assert(video.width > 0 && video.height > 0 && Number(format.duration) > 0, 'Invalid dimensions or duration: ' + name)
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  console.log('PASS: 9 classes x 114 WebM files match source bytes and have VP9, alpha, dimensions and duration')
}

async function main() {
  const { files, release } = await verifyInventory()
  await verifySources(files, release)
  verifyLauncherAndArchive(files)
  await verifyVideos(files)
  if (process.argv.includes('--installer')) {
    const name = 'WoWCompanion-' + version + '-windows-x64-setup.exe'
    const installer = join(addons, name)
    const [expected, filename] = readFileSync(installer + '.sha256', 'utf8').trim().split(/\s+/)
    assert.equal(filename, name)
    assert(lstatSync(installer).isFile(), 'Expected a regular installer file')
    assert.equal(await digest(installer), expected, name)
    console.log('PASS: ' + name + ' SHA-256 ' + expected)
  }
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
