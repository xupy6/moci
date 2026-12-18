// Build the installable Android APK from the current web UI.
// Requirements: JDK 21, Android SDK (android/local.properties or ANDROID_HOME),
// Node 24+. On ARM64 Linux, if /opt/android-arm64/aapt2 exists it is used as aapt2.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const androidDir = path.join(root, 'android')
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew'

function run(cmd, args, cwd = root, env = process.env) {
  console.log(`\n$ ${cmd} ${args.join(' ')}`)
  const result = spawnSync(cmd, args, { cwd, stdio: 'inherit', env })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

// 1) Rebuild the bundled web assets (points at the local AI proxy by default).
run(npm, ['run', 'build:android-web'])
// 2) Copy assets and config into the native project.
run(npx, ['cap', 'sync', 'android'])

const gradleArgs = ['assembleDebug', '--no-daemon']
const armAapt2 = '/opt/android-arm64/aapt2'
if (process.platform === 'linux' && fs.existsSync(armAapt2)) {
  gradleArgs.push(`-Pandroid.aapt2FromMavenOverride=${armAapt2}`)
}
const env = { ...process.env }
if (!env.JAVA_HOME && fs.existsSync('/usr/lib/jvm/java-21-openjdk-arm64')) {
  env.JAVA_HOME = '/usr/lib/jvm/java-21-openjdk-arm64'
}
run(gradlew, gradleArgs, androidDir, env)

const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version
const src = path.join(androidDir, 'app/build/outputs/apk/debug/app-debug.apk')
const releaseDir = path.join(root, 'release')
fs.mkdirSync(releaseDir, { recursive: true })
const dest = path.join(releaseDir, `Moci-v${version}-debug.apk`)
fs.copyFileSync(src, dest)
console.log(`\n[moci] APK: ${dest}`)
