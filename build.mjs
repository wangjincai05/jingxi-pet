import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { cp, copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.join(root, 'app');
const packaged = process.argv.includes('--package');

const renderers = ['pet', 'dashboard'];

/** 版本、产品名只以根 package.json 为准 */
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));

async function clean() {
  await rm(path.join(appDir, 'renderers'), { recursive: true, force: true });
  await rm(path.join(appDir, 'assets'), { recursive: true, force: true });
  await rm(path.join(appDir, 'main.js'), { force: true });
  await rm(path.join(appDir, 'preload.js'), { force: true });
}

/**
 * 不参与运行时的素材：素材处理报告，以及角色没在用的备选待机帧（idle-01 才是待机）。
 * 复制前逐个文件判断——但排除的东西必须真的没被代码引用，所以打包后还会反查一遍。
 */
const SKIP_ASSET = [/^asset-processing-report\.json$/, /^idle-0[234]\.png$/];

/** 按白名单外的规则逐个复制素材，返回被跳过的文件名 */
async function copyAssets() {
  const from = path.join(root, 'src/assets');
  const to = path.join(appDir, 'assets');
  const skipped = [];
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const source = path.join(dir, entry.name);
      const target = path.join(to, path.relative(from, source));
      if (entry.isDirectory()) {
        await mkdir(target, { recursive: true });
        await walk(source);
        continue;
      }
      if (SKIP_ASSET.some((pattern) => pattern.test(entry.name))) {
        skipped.push(entry.name);
        continue;
      }
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(source, target);
    }
  };
  await mkdir(to, { recursive: true });
  await walk(from);
  return skipped;
}

/** 把 app/ 里所有会读素材的文本拼起来，用来反查“某个素材到底有没有被引用” */
async function collectBundleText() {
  const parts = [];
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      if (!/\.(js|html|css|json)$/.test(entry.name)) continue;
      parts.push(await readFile(full, 'utf8'));
    }
  };
  await walk(appDir);
  return parts.join('\n');
}

async function bundle() {
  await clean();
  await build({
    entryPoints: [path.join(root, 'src/main/main.ts')],
    bundle: true,
    outfile: path.join(appDir, 'main.js'),
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    sourcemap: false,
    logLevel: 'info',
  });
  await build({
    entryPoints: [path.join(root, 'src/preload/preload.ts')],
    bundle: true,
    outfile: path.join(appDir, 'preload.js'),
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    logLevel: 'info',
  });
  for (const name of renderers) {
    await build({
      entryPoints: [path.join(root, `src/renderer/${name}/index.ts`)],
      bundle: true,
      outfile: path.join(appDir, `renderers/${name}/index.js`),
      platform: 'browser',
      format: 'iife',
      target: 'chrome120',
      logLevel: 'info',
    });
    for (const file of ['index.html', 'index.css']) {
      const source = path.join(root, `src/renderer/${name}/${file}`);
      try {
        await stat(source);
      } catch {
        continue;
      }
      await mkdir(path.join(appDir, `renderers/${name}`), { recursive: true });
      await copyFile(source, path.join(appDir, `renderers/${name}/${file}`));
    }
  }
  const skippedAssets = await copyAssets();
  // 反查：被排除的素材若在代码里出现过，说明排除规则已经过时，直接让构建失败
  const bundleText = await collectBundleText();
  for (const name of skippedAssets) {
    const stem = name.replace(/\.[^.]+$/, '');
    if (bundleText.includes(stem)) throw new Error(`assets/${name} 已被代码引用，不能加进 SKIP_ASSET`);
  }
  if (skippedAssets.length > 0) console.log(`跳过未使用素材 ${skippedAssets.length} 个：${skippedAssets.join(', ')}`);
  // 运行时的 package.json 由根配置生成，不再维护第二份版本号
  await writeFile(
    path.join(appDir, 'package.json'),
    JSON.stringify({ name: pkg.name, version: pkg.version, productName: pkg.productName, private: true, main: 'main.js' }, null, 2),
    'utf8',
  );
}

/** 只留中文/英文语言包，并清掉 electron 自带的默认应用，交付目录能小一大截 */
async function trimElectronDist(releaseDir) {
  const localesDir = path.join(releaseDir, 'locales');
  const keep = new Set(['zh-CN.pak', 'en-US.pak']);
  try {
    for (const file of await readdir(localesDir)) {
      if (!keep.has(file)) await rm(path.join(localesDir, file), { force: true });
    }
  } catch {
    // 没有 locales 目录就跳过
  }
  await rm(path.join(releaseDir, 'resources/default_app.asar'), { force: true });
  // electron dist 里可能残留运行期调试日志
  await rm(path.join(releaseDir, 'debug.log'), { force: true });
}

/** 优先打成 asar；失败则回退成散文件目录 */
async function packAppResources(releaseDir) {
  const asarPath = path.join(releaseDir, 'resources/app.asar');
  try {
    const asar = require('@electron/asar');
    await asar.createPackage(appDir, asarPath);
    return 'app.asar';
  } catch (error) {
    console.warn(`asar 打包失败，回退为目录：${error.message}`);
    await cp(appDir, path.join(releaseDir, 'resources/app'), { recursive: true });
    return 'resources/app';
  }
}

/** 把 png 包成单张 256×256 的 ico（PNG 压缩格式） */
async function writeIco(pngPath, icoPath) {
  const sharp = require('sharp');
  const png = await sharp(pngPath)
    .resize(256, 256, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  const entry = Buffer.alloc(16);
  entry.writeUInt8(0, 0);
  entry.writeUInt8(0, 1);
  entry.writeUInt8(0, 2);
  entry.writeUInt8(0, 3);
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(png.length, 8);
  entry.writeUInt32LE(22, 12);
  await writeFile(icoPath, Buffer.concat([header, entry, png]));
}

/** 写入 exe 图标；失败只告警，不影响可运行性 */
async function applyExeIcon(exePath) {
  const icoPath = path.join(root, 'release', 'app.ico');
  try {
    const ResEdit = require('resedit');
    const { readFileSync, writeFileSync } = require('node:fs');
    await writeIco(path.join(root, 'src/assets/pet/core-ip.png'), icoPath);
    const exe = ResEdit.NtExecutable.from(readFileSync(exePath));
    const resources = ResEdit.NtExecutableResource.from(exe);
    const iconFile = ResEdit.Data.IconFile.from(readFileSync(icoPath));
    ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
      resources.entries,
      1,
      1033,
      iconFile.icons.map((icon) => icon.data),
    );
    resources.outputResource(exe);
    writeFileSync(exePath, Buffer.from(exe.generate()));
    console.log('exe 图标已写入');
  } catch (error) {
    console.warn(`exe 图标写入失败（不影响运行）：${error.message}`);
  } finally {
    await rm(icoPath, { force: true });
  }
}

async function packageApp() {
  const electronDist = path.join(root, 'node_modules/electron/dist');
  const releaseDir = path.join(root, 'release', pkg.productName);
  await rm(path.join(root, 'release'), { recursive: true, force: true });
  await mkdir(releaseDir, { recursive: true });
  await cp(electronDist, releaseDir, { recursive: true });
  const exe = path.join(releaseDir, `${pkg.productName}.exe`);
  await rename(path.join(releaseDir, 'electron.exe'), exe);
  await trimElectronDist(releaseDir);
  const appLocation = await packAppResources(releaseDir);
  await applyExeIcon(exe);

  // 交付目录里的说明书版本行与 package.json 对齐
  const readme = await readFile(path.join(root, '使用说明.txt'), 'utf8');
  await writeFile(path.join(releaseDir, '使用说明.txt'), readme.replace(/版本\s*v[\d.]+/, `版本 v${pkg.version}`), 'utf8');

  const files = await readdir(releaseDir);
  const info = await stat(exe);
  await writeFile(
    path.join(root, 'release', 'manifest.json'),
    JSON.stringify(
      {
        productName: pkg.productName,
        version: pkg.version,
        platform: 'win32',
        arch: 'x64',
        exe: path.basename(exe),
        bytes: info.size,
        app: appLocation,
        files,
      },
      null,
      2,
    ),
    'utf8',
  );
  console.log(`Packaged: ${exe} (${(info.size / 1024 / 1024).toFixed(1)} MB, app=${appLocation})`);
}

await bundle();
if (packaged) await packageApp();
console.log('Build complete.');
