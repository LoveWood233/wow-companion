import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { platform } from 'node:process'

import { afterEach, describe, expect, it } from 'vitest'

import {
  buildMountedStaticAssetPath,
  normalizeStaticAssetPath,
  parseStaticAssetRequestPath,
  resolveStaticAssetFilePath,
} from './paths'

describe('static asset paths', () => {
  const tempRoots: string[] = []

  afterEach(async () => {
    for (const root of tempRoots) {
      await rm(root, { recursive: true, force: true })
    }
    tempRoots.length = 0
  })

  it('normalizes valid asset paths and rejects traversal-like segments', () => {
    expect(normalizeStaticAssetPath('dist/ui/index.html')).toBe('dist/ui/index.html')
    expect(normalizeStaticAssetPath('./dist/ui/index.html')).toBeUndefined()
    expect(normalizeStaticAssetPath('../secret.txt')).toBeUndefined()
    expect(normalizeStaticAssetPath('dist/../ui/index.html')).toBeUndefined()
  })

  it('parses session-scoped mounted plugin request path and rejects malformed routes', () => {
    expect(parseStaticAssetRequestPath('/_wow-companion/extensions/wow-companion-plugin-game-chess/sessions/asset-session-1/ui/dist/ui/index.html')).toEqual({
      extensionId: 'wow-companion-plugin-game-chess',
      assetSessionId: 'asset-session-1',
      assetPath: 'dist/ui/index.html',
    })
    expect(parseStaticAssetRequestPath('/_wow-companion/extensions/wow-companion-plugin-game-chess/ui/dist/ui/index.html')).toBeUndefined()
    expect(parseStaticAssetRequestPath('/_wow-companion/extensions/wow-companion-plugin-game-chess/sessions/asset-session-1/ui/../../etc/passwd')).toBeUndefined()
    expect(parseStaticAssetRequestPath('/_wow-companion/extensions//sessions/asset-session-1/ui/index.html')).toBeUndefined()
    expect(parseStaticAssetRequestPath('/_wow-companion/extensions/wow-companion-plugin-game-chess//sessions/asset-session-1/ui/index.html')).toBeUndefined()
    expect(parseStaticAssetRequestPath('/_wow-companion/extensions/wow-companion-plugin-game-chess/sessions//ui/index.html')).toBeUndefined()
    expect(parseStaticAssetRequestPath('/_wow-companion/extensions/wow-companion-plugin-game-chess/sessions/asset-session-1//ui/index.html')).toBeUndefined()
    expect(parseStaticAssetRequestPath('/_wow-companion/extensions/p/sessions/s/ui/safe%2F..%2Fsecret.txt')).toBeUndefined()
    expect(parseStaticAssetRequestPath('/_wow-companion/extensions/p%/sessions/s/ui/index.html')).toBeUndefined()
  })

  it('builds session-scoped mounted asset path with encoded segments', () => {
    expect(buildMountedStaticAssetPath({
      extensionId: 'wow-companion-plugin-game-chess',
      assetSessionId: 'asset-session-1',
      assetPath: 'dist/ui/index.html',
    })).toBe('/_wow-companion/extensions/wow-companion-plugin-game-chess/sessions/asset-session-1/ui/dist/ui/index.html')
    expect(buildMountedStaticAssetPath({
      extensionId: 'wow-companion-plugin-game-chess',
      assetSessionId: 'asset-session-1',
      assetPath: 'dist/ui/file name.html',
    })).toBe('/_wow-companion/extensions/wow-companion-plugin-game-chess/sessions/asset-session-1/ui/dist/ui/file%20name.html')
    expect(buildMountedStaticAssetPath({
      extensionId: 'bad/id',
      assetSessionId: 'asset-session-1',
      assetPath: 'dist/ui/index.html',
    })).toBeUndefined()
    expect(buildMountedStaticAssetPath({
      extensionId: 'wow-companion-plugin-game-chess',
      assetSessionId: 'bad session',
      assetPath: 'dist/ui/index.html',
    })).toBeUndefined()
  })

  it('resolves only files inside plugin root', async () => {
    const root = await mkdtemp(join(tmpdir(), 'wow-companion-plugin-assets-'))
    tempRoots.push(root)

    await mkdir(join(root, 'dist', 'ui'), { recursive: true })
    await writeFile(join(root, 'dist', 'ui', 'index.html'), '<html></html>')

    await expect(resolveStaticAssetFilePath(root, 'dist/ui/index.html')).resolves.toBe(join(root, 'dist', 'ui', 'index.html'))
    await expect(resolveStaticAssetFilePath(root, '../outside.txt')).resolves.toBeUndefined()
  })

  it('rejects symlinked plugin asset files that resolve outside plugin root', async () => {
    const root = await mkdtemp(join(tmpdir(), 'wow-companion-plugin-assets-'))
    const outsideRoot = await mkdtemp(join(tmpdir(), 'wow-companion-plugin-assets-outside-'))
    tempRoots.push(root, outsideRoot)

    const outsideFile = join(outsideRoot, 'secret.txt')
    await writeFile(outsideFile, 'secret')
    // Windows permits directory junctions without the file symlink privilege.
    const windows = platform === 'win32'
    await symlink(windows ? outsideRoot : outsideFile, join(root, 'link-name'), windows ? 'junction' : 'file')

    const asset = windows ? 'link-name/secret.txt' : 'link-name'
    await expect(resolveStaticAssetFilePath(root, asset)).resolves.toBeUndefined()
  })
})
