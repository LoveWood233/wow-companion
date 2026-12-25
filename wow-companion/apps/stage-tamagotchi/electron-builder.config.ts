/* eslint-disable no-template-curly-in-string */

import type { Configuration } from 'electron-builder'

import { execSync } from 'node:child_process'
import { lstat } from 'node:fs/promises'
import { resolve } from 'node:path'

import { isMacOS } from 'std-env'

import petActions from './src/shared/dsh-pet-actions.json'

import { companionReleaseVersion, generateReleaseManifest, writeUpdateManifest } from './scripts/companion-release/files'
import { companionBridgeFiles } from './src/shared/wow-delivery'

const releasedPetClasses = ['战士', '猎人', '法师', '盗贼', '圣骑士', '术士', '牧师', '德鲁伊', '萨满']
const petFiles = releasedPetClasses.flatMap(name => petActions.files.map(file => `${name}/${file}`))

function hasXcode26OrAbove() {
  if (!isMacOS)
    return false
  try {
    const output = execSync('xcodebuild -version')
      .toString()

      .match(/Xcode (\d+)/)
    if (!output)
      return false
    return Number.parseInt(output[1], 10) >= 26
  }
  catch {
    return false
  }
}

/**
 * Determine whether to use the .icon format for the macOS app icon based on the
 * Xcode version while building.
 * This is friendly to developers whose macOS and/or Xcode versions are below 26.
 */
const useIconFormattedMacAppIcon = hasXcode26OrAbove()
if (isMacOS && !useIconFormattedMacAppIcon) {
  console.warn('[electron-builder/config] Warning: Xcode version is below 26. Using .icns format for macOS app icon.')
}
else if (isMacOS) {
  // NOTICE: This success-path message intentionally uses stderr via `console.warn`.
  // The artifact metadata CLI imports this config and is used in GitHub Actions
  // command substitution for `GITHUB_ENV`; writing this log to stdout would break
  // machine-readable output such as `BUNDLE_NAME=$(...)`.
  console.warn('[electron-builder/config] Xcode version is 26 or above. Using .icon format for macOS app icon.')
}

export default {
  appId: 'ai.wow.companion',
  productName: '魔兽陪伴精灵',
  directories: {
    output: 'dist',
    buildResources: 'build',
  },
  // // For self-publishing, testing, and distribution after modified the code without access to
  // // an Apple Developer account, comment and uncomment the following lines.
  // // Later on when you obtained one, you can set up the necessary certificates and provisioning
  // // profiles to enable these security features.
  // //
  // // https://www.bigbinary.com/blog/code-sign-notorize-mac-desktop-app
  // // https://kilianvalkhof.com/2019/electron/notarizing-your-electron-application/
  // afterSign: async (context) => {
  //   const { electronPlatformName, appOutDir } = context
  //   if (electronPlatformName !== 'darwin')
  //     return
  //   if (env.CI !== 'true') {
  //     console.warn('Skipping notarizing step. Packaging is not running in CI')
  //     return
  //   }

  //   const appName = context.packager.appInfo.productFilename
  //   await notarize({
  //     appPath: `${appOutDir}/${appName}.app`,
  //     teamId: env.APPLE_DEVELOPER_TEAM_ID!,
  //     appleId: env.APPLE_DEVELOPER_APPLE_ID!,
  //     appleIdPassword: env.APPLE_DEVELOPER_APPLE_APP_SPECIFIC_PASSWORD!,
  //   })
  // },
  files: [
    'out/**',
    '!out/renderer/dsh-pet/builtin{,/**}',
    'resources/**',
    '!resources/wow-companion-python{,/**}',
    'package.json',
    // NOTICE: Exclude npm `electron` package from app payload.
    // Electron runtime is already provided by the outer app bundle; bundling a nested
    // `node_modules/electron/dist/Electron.app` makes electron-builder deep-sign it and
    // fails on non-code resources (for example `locale.pak`) with timestamp/signing errors.
    '!**/node_modules/electron{,/**}',
    // Workspace hoisting exposes build tools to electron-builder's file walk.
    // The packaged app has no runtime import of these tools.
    '!**/node_modules/@rolldown{,/**}',
    '!**/node_modules/rolldown{,/**}',
    '!**/node_modules/lightningcss{,/**}',
    '!**/node_modules/lightningcss-*{,/**}',
    '!**/node_modules/fsevents{,/**}',
    // Transformers runs inside browser workers in the desktop app. Sharp is its
    // Node-only image backend and has no packaged main-process consumer.
    '!**/node_modules/sharp{,/**}',
    '!**/node_modules/@img/sharp-*{,/**}',
    '!**/node_modules/onnxruntime-node{,/**}',
    // uiohook-napi loads the selected prebuild. Its bundled libuiohook C source is
    // only used to build that binary and does not participate in runtime loading.
    '!**/node_modules/uiohook-napi/libuiohook{,/**}',
    '!**/.vscode/*',
    '!src/**/*',
    // Linked workspaces contain browser tests and stories alongside application modules.
    '!**/*.test.{ts,tsx,js,mjs,cjs}',
    '!**/*.spec.{ts,tsx,js,mjs,cjs}',
    '!**/*.story.vue',
    '!**/__tests__/**',
    '!**/node_modules/**/{CHANGELOG.md,README.md,README,readme.md,readme}',
    '!**/node_modules/**/{.turbo,test,src,__tests__,tests,example,examples}',
    '**/node_modules/debug/**/*',
    '**/node_modules/superjson/**/*',
    '!electron.vite.config.{js,ts,mjs,cjs}',
    '!vite.config.{js,ts,mjs,cjs}',
    '!uno.config.{js,ts,mjs,cjs}',
    '!{.eslintcache,eslint.config.ts,.yaml,dev-app-update.yml,CHANGELOG.md,README.md}',
    '!{.env,.env.*,.npmrc,pnpm-lock.yaml}',
    '!**/{.env,.env.*,.npmrc,.pnpmrc,.yarnrc,.yarnrc.yml}',
    '!**/{bridge-config*.json,app-config.json,*.log,*.pfx,*.p12,id_rsa,id_ed25519}',
    '!**/{Local Storage,IndexedDB,Session Storage}{,/**}',
    '!{tsconfig.json}',
  ],
  asar: true,
  asarUnpack: [
    '**/*.node',
    '**/node_modules/@auv-js/cli-*/bin/**',
  ],
  extraResources: [
    {
      from: '../../../assets/video-webm',
      to: 'wow-class-videos-webm',
      filter: petFiles,
    },
    { from: 'resources/wow-companion-release.json', to: 'wow-companion-release.json' },
    { from: 'resources/wow-local-update.ps1', to: 'wow-local-update.ps1' },
    { from: 'resources/wow-companion-python', to: 'wow-companion-python' },
    { from: '../../../WOWAddons/WoWMapCompanion', to: 'wow-companion-addons/WoWMapCompanion', filter: ['*.lua', '*.toc'] },
    { from: '../../../WOWAddons/WoWForeverCompanion', to: 'wow-companion-addons/WoWForeverCompanion', filter: ['*.lua', '*.toc'] },
    {
      from: '../../../WOWAddons/WoWCompanionBridge',
      to: 'wow-companion-bridge',
      // Keep local calibration, logs, and process identifiers out of the release.
      filter: [...companionBridgeFiles],
    },
  ],
  extraFiles: [
    { from: '../../../WOWAddons/packaging/portable-guide.html', to: '使用说明.html' },
    { from: '../../../WOWAddons/packaging/Start-WoWCompanion.cmd', to: 'Start-WoWCompanion.cmd' },
    { from: '../../../WOWAddons/packaging/portable-readme.txt', to: '先读我.txt' },
    { from: '../../LICENSE', to: 'LICENSE-APPLICATION.txt' },
    ...['WoWMapCompanion', 'WoWForeverCompanion', 'WoWMacroImport'].map(name => ({
      from: `../../../WOWAddons/${name}`,
      to: `AddOns/${name}`,
      filter: ['*.lua', '*.toc', 'README.md'],
    })),
    { from: '../../../WOWAddons/data/retail-portals', to: 'data/retail-portals', filter: ['*.html', '*.json', '*.sqlite3', '*.csv', '*.md', '*.txt'] },
  ],
  beforePack: async (context) => {
    const animationRoot = resolve(context.packager.projectDir, '../../../assets/video-webm')
    await Promise.all(petFiles.map(async (file) => {
      const info = await lstat(resolve(animationRoot, file))
      if (!info.isFile() || !info.size)
        throw new Error(`Missing animation: ${file}`)
    }))
    if (context.electronPlatformName === 'win32')
      await generateReleaseManifest(context.packager.projectDir, resolve(context.packager.projectDir, '..', '..', '..', 'WOWAddons'), context.packager.appInfo.version)
  },
  afterSign: async (context) => {
    if (context.electronPlatformName === 'win32')
      await writeUpdateManifest(context.appOutDir)
  },
  extraMetadata: {
    version: companionReleaseVersion,
    name: 'wow-companion',
    main: 'out/main/index.js',
    homepage: 'https://github.com/LoveWood233/wow-companion',
    repository: 'https://github.com/LoveWood233/wow-companion',
    license: 'MIT',
  },
  win: {
    executableName: 'wow-companion',
    icon: 'resources/wow-companion.ico',
    target: [{ target: 'nsis', arch: ['x64'] }],
    artifactName: 'wow-companion-${version}-windows-${arch}-portable.${ext}',
    publish: null,
  },
  nsis: {
    differentialPackage: false,
    artifactName: 'wow-companion-${version}-windows-${arch}-setup.${ext}',
    shortcutName: '${productName}',
    uninstallDisplayName: '${productName}',
    createDesktopShortcut: 'always',
    deleteAppDataOnUninstall: false,
    perMachine: false,
    // The companion uses local side-by-side updates, so it does not ship electron-updater's elevation helper.
    packElevateHelper: false,
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    runAfterFinish: true,
  },
  mac: {
    entitlements: 'build/entitlements.mac.plist',
    entitlementsInherit: 'build/entitlements.mac.plist',
    // NOTICE: Same channel rule as Windows. Keep `${arch}` here so generated metadata resolves
    // to architecture-specific update feeds on macOS (for example: `latest-x64-mac.yml`, `latest-arm64-mac.yml`).
    publish: {
      provider: 'github',
      owner: 'moeru-ai',
      repo: 'wow-companion',
      // NOTICE: `channel: 'latest-${arch}'` matters because electron-builder expands
      // `${arch}` before it writes any publish metadata, and electron-updater later
      // reuses that expanded channel string when deciding which `*.yml` file to fetch.
      //
      // Without this, the updater would look for `latest-mac.yml` for both x64 and arm64 macOS builds,
      // which means the x64 build would be used for arm64 (Apple Silicon) users, causing suboptimal performance and higher resource usage. By embedding `${arch}`
      // into the channel name, we ensure that the updater looks for `latest-x64-mac.yml` and `latest-arm64-mac.yml` respectively.
      //
      // This is how channel name was constructed:
      //
      // 1. `expandPublishConfig(...)` expands string values in the publish config.
      //    That is where `latest-${arch}` becomes `latest-x64` or `latest-arm64`.
      //    https://github.com/electron-userland/electron-builder/blob/ed422f36540a93e9bd2a19bc7a5e729bf2b033ea/packages/app-builder-lib/src/publish/PublishManager.ts#L521-L532
      //
      // 2. The expanded publish config is written into `app-update.yml`.
      //    The packaged app therefore carries `channel: latest-x64` or
      //    `channel: latest-arm64`, not the literal template string.
      //    https://github.com/electron-userland/electron-builder/blob/ed422f36540a93e9bd2a19bc7a5e729bf2b033ea/packages/app-builder-lib/src/publish/PublishManager.ts#L93-L96
      //
      // 3. electron-builder also uses that expanded channel when generating update
      //    metadata files. `getUpdateInfoFileName(channel, packager, arch)` builds the
      //    filename as:
      //      `${channel}${osSuffix}${getArchPrefixForUpdateFile(arch, packager)}.yml`
      //    https://github.com/electron-userland/electron-builder/blob/ed422f36540a93e9bd2a19bc7a5e729bf2b033ea/packages/app-builder-lib/src/publish/updateInfoBuilder.ts#L65-L68
      //
      // 4. For macOS, `osSuffix` is `-mac` and `getArchPrefixForUpdateFile(...)`
      //    returns an empty string. So:
      //      `latest-x64`   -> `latest-x64-mac.yml`
      //      `latest-arm64` -> `latest-arm64-mac.yml`
      //    This is the publish-time side of the behavior.
      //
      // 5. At runtime, electron-updater reads the embedded `app-update.yml` and takes
      //    its `channel` value. It does not reconstruct `latest-${arch}` itself; it
      //    consumes the already-expanded value from step 2.
      //
      // 6. `Provider.getChannelFilePrefix()` appends the platform suffix:
      //    - macOS -> `-mac`
      //    - Windows -> ``
      //    - Linux x64 -> `-linux`
      //    - Linux non-x64 -> `-linux-${arch}`
      //    https://github.com/electron-userland/electron-builder/blob/ed422f36540a93e9bd2a19bc7a5e729bf2b033ea/packages/electron-updater/src/providers/Provider.ts#L44-L52
      //
      // 7. `getCustomChannelName(channel)` then returns:
      //      `${channel}${this.getChannelFilePrefix()}`
      //    So the updater turns:
      //      `latest-x64`   -> `latest-x64-mac`
      //      `latest-arm64` -> `latest-arm64-mac`
      //    https://github.com/electron-userland/electron-builder/blob/ed422f36540a93e9bd2a19bc7a5e729bf2b033ea/packages/electron-updater/src/providers/Provider.ts#L58-L60
      //
      // 8. GitHubProvider passes that channel name into `getChannelFilename(channel)`,
      //    which simply appends `.yml`, so the final lookup becomes:
      //      `latest-x64-mac.yml`
      //      `latest-arm64-mac.yml`
      //    https://github.com/electron-userland/electron-builder/blob/ed422f36540a93e9bd2a19bc7a5e729bf2b033ea/packages/electron-updater/src/util.ts#L27-L29
      //    https://github.com/electron-userland/electron-builder/blob/ed422f36540a93e9bd2a19bc7a5e729bf2b033ea/packages/electron-updater/src/providers/GitHubProvider.ts#L132-L145
      //
      // Resulting filenames with this config:
      // - macOS x64 -> `latest-x64-mac.yml`
      // - macOS arm64 -> `latest-arm64-mac.yml`
      // - Windows x64 -> `latest-x64.yml`
      // - Linux x64 -> `latest-x64-linux.yml`
      // - Linux arm64 -> `latest-arm64-linux-arm64.yml`
      channel: 'latest-${arch}',
    },
    extendInfo: {
      NSAppleEventsUsageDescription: '魔兽陪伴精灵使用自动化功能完成电脑操作。',
      NSMicrophoneUsageDescription: '魔兽陪伴精灵需要麦克风权限进行语音交互。',
      NSSpeechRecognitionUsageDescription: '魔兽陪伴精灵使用 Apple Speech 在本机转写语音。',
      NSCameraUsageDescription: '魔兽陪伴精灵需要摄像头权限理解画面。',
      NSBluetoothAlwaysUsageDescription: '魔兽陪伴精灵使用蓝牙读取游戏手柄输入。',
    },
    // For self-publishing, testing, and distribution after modified the code without access to
    // an Apple Developer account, comment and uncomment the following 4 lines.
    // Later on when you obtained one, you can set up the necessary certificates and provisioning
    // profiles to enable these security features.
    // hardenedRuntime: false,
    hardenedRuntime: true,
    // notarize: false,
    notarize: true,
    executableName: 'wow-companion',
    icon: useIconFormattedMacAppIcon ? 'icon.icon' : 'icon.icns',
  },
  dmg: {
    artifactName: '${productName}-${version}-darwin-${arch}.${ext}',
  },
  linux: {
    target: [
      'deb',
      'rpm',
    ],
    // NOTICE: Same channel rule as Windows/macOS. Keep `${arch}` to avoid x64/arm64 feed collisions on Linux.
    publish: {
      provider: 'github',
      owner: 'moeru-ai',
      repo: 'wow-companion',
      channel: 'latest-${arch}',
    },
    category: 'Utility',
    synopsis: '魔兽世界桌面陪伴助手',
    description: '魔兽陪伴精灵提供魔兽世界角色状态、装备分析、插件管理和桌面语音陪伴。',
    executableName: 'wow-companion',
    artifactName: '${productName}-${version}-linux-${arch}.${ext}',
    icon: 'build/icon.png',
  },
  appImage: {
    artifactName: '${productName}-${version}-linux-${arch}.${ext}',
  },
  npmRebuild: false,

} satisfies Configuration
