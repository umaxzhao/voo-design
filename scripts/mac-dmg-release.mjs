import { createHash } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { copyFile, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { releaseChannel } from './desktop-release-plan.mjs';

const require = createRequire(import.meta.url);
const yaml = require('js-yaml');
const { buildBlockMap } = require('app-builder-lib/out/targets/blockmap/blockmap');

// Only replace builder output after the final image passes Apple trust checks
// and its replacement metadata has been prepared. Publish the manifest last.
export async function finalizeSignedDmg(output, version, arch, notarizeAndVerify) {
  const name = `VOO-Design-${version}-mac-${arch}.dmg`;
  const manifestName = `${releaseChannel(version)}-mac.yml`;
  const manifest = yaml.load(await readFile(path.join(output, manifestName), 'utf8'));
  const entries = manifest.files?.filter(entry => entry.url === name);
  if (manifest.version !== version || entries?.length !== 1) {
    throw new Error(`Expected the current disk image in ${manifestName}.`);
  }
  const staging = await mkdtemp(path.join(output, '.signed-dmg-'));
  try {
    const image = path.join(staging, name);
    await copyFile(path.join(output, name), image, constants.COPYFILE_FICLONE);
    const trust = await notarizeAndVerify(image);
    const info = await buildBlockMap(image, 'gzip', image + '.blockmap');
    const blockmapSha256 = createHash('sha256').update(await readFile(image + '.blockmap')).digest('hex');
    Object.assign(entries[0], { sha512: info.sha512, size: info.size });
    if (manifest.path === name) manifest.sha512 = info.sha512;
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(image)) hash.update(chunk);
    const sha256 = hash.digest('hex');
    await writeFile(image + '.sha256', `${sha256}  ${name}\n`);
    await writeFile(path.join(staging, manifestName), yaml.dump(manifest, { lineWidth: -1 }));
    for (const file of [name, name + '.blockmap', name + '.sha256', manifestName]) {
      await rename(path.join(staging, file), path.join(output, file));
    }
    return { ...trust, file: name, sha256, size: info.size, blockmapSha256 };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
