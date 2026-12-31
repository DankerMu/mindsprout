// Test-only driver mounted from the same Git commit as the synthetic corpus.
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { rm, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { crc32, gunzipSync } from 'node:zlib';

// Reviewed 1600 px renders on the pinned amd64 stack. A repeatable missing
// glyph, shifted label or empty scan must fail even if both reads agree.
const renders = {
  '03.docx-1': '91764b7953cbd0d00a88e0694051e170e4776f0e16c69b3c8b81f298fa5b297a',
  '04.docx-1': '46bac4ea9fa8918d10c362fadb64829c2658c03fece0a3d37108e78fe5438ff0',
  '14.doc-1': '629e6a3c1fe23f99445ab379faac889257ce9793fa9dd9d08bf09897eb9dce78',
  '15.doc-1': '0c8edcabb8ebe871304e0a16e44966476c1eaacddc64d8d9fd472699f65cc2e9',
  '16.docx-1': '6805ec9425a2d1ec48bb4246931ae3b8feb816ac85e75751bb351926acba6801',
  '17.docx-1': 'f2b82d57bbd854a21fd4bc675854692c0783458dbc74f275a1317cc4c00909bb',
  '11.pdf-1': 'ae847e6498ac4d1240754cd417151d1522bd4ff5ed679bb40df3a6a3ae55ee33',
  '12.pdf-1': '3fe1d24e3e088559091a2467dc4e8cb36a607c224217602902a5e07b97384ee8',
  '18.pdf-2': '9b2d64c544ec9438c822f82875ac877c1dea6431b46b132383a9e5ed976c1a91',
  '18.pdf-4': '6135f7515654a3e90e416c401afdb980504cb3e85076ca9fbaf023ddad0f49d5',
  '19.pdf-2': 'f54177cad990b93ef09a531e55fff416f5f89b0c9381d22a3726e8eececc1dba',
  '19.pdf-4': 'd442e7005a2fafb4452c944c237d1b3e70829133c1bdf0b98b931f8090882251',
  '09.pdf-1': 'fa8528865be3f2b1be420a5eb4e495c0ad8336c27ce0c984bfa0cbd22260d29b',
  '10.pdf-1': 'd1d051737622e05db15c50f157591fc9e7264bc5d1e57e7f077616286a08b1fb',
  '13.pdf-1': '5a2fe1b867602d939b528fb844a7f99a236b6a7dd6846893433fe9171ff792c6',
  '13.pdf-3': '2d486f85ea481ea18c2e49f48300d52967ca61bcdadb62c5643d02481b20e82e',
};

function check(condition) {
  if (!condition) throw Error('invalid reader evidence');
}

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function readCorpus(root) {
  const dir = root instanceof URL ? fileURLToPath(root) : root;
  const manifest = readFileSync(join(dir, 'manifest.json'));
  check(hash(manifest) === '13ec3d4d3a1f7247b7519b05e48d14f0ed226e9f3f4fc8f4af8f9e2a3bd764ba');
  const { files, reference } = JSON.parse(manifest.toString());
  return files.map((entry) => {
    const path = join(dir, entry.file);
    const bytes = entry.file.endsWith('.md')
      ? gunzipSync(readFileSync(path + '.gz'), { maxOutputLength: 4096 })
      : readFileSync(path);
    check(hash(bytes) === entry.sha256);
    return { entry, reference, source: { kind: 'file', filename: entry.file, bytes } };
  });
}

// Independent page references from the reviewed bilingual corpus. Bind the
// physical page and part kind along with every internal tab, line and word.
// Trim outer whitespace only (Writer adds a final tab to the two B tables).
const textPages = {
  '01.doc': ['356e038ae73ff47e68201e11725ea85e5f6db4e1729f1f8e6675d77dcf6e0385'],
  '02.doc': ['e2813ad7bd89e42962c1abc8e44bd6fc0a30270666e1da18706d88698d25c3e1'],
  '03.docx': ['459b5b9959195f8088b38716a40bf2c35e47497babe93f7228c371252ae968d9'],
  '04.docx': ['31fd18360e47c856e6bfaabce64e62fb09a5839e09d7f9687706bab62c8879a9'],
  '09.pdf': [],
  '10.pdf': [],
  '11.pdf': ['d282dd8b850478564ceaa63e6fa208e1c618572b27c42af36a70a4c1d85de300'],
  '12.pdf': ['37b0ffa13fe3cdec3211c42df13ea01eb5455651f28b0e3f1512e5a134c8262a'],
  '13.pdf': ['6f99a88fdb4963ccdecfc39cfaa4e8269390247b1c48b476f74ba7a55eef48d9'],
  '14.doc': ['0398092672946269c096a7967fd2f9aba8618374b3d9971e879ab795cde5c2a1'],
  '15.doc': ['b5f3a211aa8f04d7af54a65de2d744bfc8416458b646d6b094224dff2483fbff'],
  '16.docx': ['0398092672946269c096a7967fd2f9aba8618374b3d9971e879ab795cde5c2a1'],
  '17.docx': ['b5f3a211aa8f04d7af54a65de2d744bfc8416458b646d6b094224dff2483fbff'],
  '18.pdf': [
    'cf69b8cd6b65d745b87388028c4dea22d531ea353521480d1166487c0239001a',
    '183f4c83129f582037ffe55329e9c9a004c59e9ac3682523e690416cc1aaa8f4',
  ],
  '19.pdf': [
    'be5e29f31268ad4b19d6fea8dacbc9b93d89b62f318ad43fc8b9a35112fbe253',
    '37873bb6ebc57a5458aa8a00581f28acc4468fe336cb21e9994d84874018b245',
  ],
};

function checkText(file, parts) {
  const actual = parts.map(({ page, kind, text }) =>
    hash(JSON.stringify([page, kind, text.trim()])),
  );
  check(isDeepStrictEqual(actual, textPages[file]));
}

function checkRender(file, part) {
  check(part.mediaType === 'image/png' && Math.max(part.width, part.height) === 1600);
  check(hash(part.bytes) === renders[file + '-' + part.page]);
}

function verifyParts(entry, parts, literal) {
  const texts = [];
  let visuals = 0,
    id = 0;
  for (const [index, role] of entry.pages.split(',').entries()) {
    if (role === 'B') continue;
    for (const expected of role) {
      const part = parts[id++];
      check(part?.id === id && part.page === (literal ? undefined : index + 1));
      if (expected === 'I') {
        check(part.kind === 'image');
        checkRender(entry.file, part);
        visuals++;
      } else {
        check(['table', 'text'].includes(part.kind) && part.text.trim());
        texts.push(part);
      }
    }
  }
  check(parts.length === id);
  return { texts, visuals };
}

export function verifyReading(entry, { original, input, source }) {
  check(hash(original) === entry.sha256);
  const format = entry.file.split('.')[1];
  const literal = format === 'md' || format === 'txt';
  const pages = literal ? 0 : entry.pages.split(',').length;
  check(input.kind === 'whole' && input.pages === pages);
  const { texts, visuals } = verifyParts(entry, input.parts, literal);
  if (literal) check(texts[0].kind === 'text' && Buffer.from(texts[0].text).equals(original));
  else checkText(entry.file, texts);
  const textBytes = texts.reduce((n, { text }) => n + Buffer.byteLength(text), 0);
  check(isDeepStrictEqual(source, { format, bytes: original.length, pages, visuals, textBytes }));
  return true;
}

const workspace = '/tmp';
const residue = () => readdirSync(workspace);

// These offsets and stored ZIP entries are specific to the digest-checked corpus.
// Neither mutation writes to the mounted files or includes executable content.
export function challengeSources(corpus) {
  const copy = (file) => {
    const { source } = corpus.find(({ entry }) => entry.file === file);
    return { ...source, bytes: Buffer.from(source.bytes) };
  };
  const macro = copy('01.doc');
  const directory = 17408 + 128;
  macro.bytes.write('Macros\0', directory, 'utf16le');
  macro.bytes.writeUInt16LE(14, directory + 64);
  const linked = copy('16.docx');
  const zip = linked.bytes;
  const name = 'word/document.xml';
  const local = zip.indexOf(name) - 30;
  const central = zip.lastIndexOf(name) - 46;
  const start = local + 30 + name.length + zip.readUInt16LE(local + 28);
  const xml = zip.subarray(start, start + zip.readUInt32LE(local + 18));
  // Trade redundant default table styling for a hyperlink. Keep the stored
  // record length and all following offsets intact, updating both checksums.
  const linkedXml = xml
    .toString()
    .replace(/<w:tblLook [^>]+\/>/u, '')
    .replace('<w:r>', `<w:fldSimple w:instr='HYPERLINK "https://example.invalid/seedlings"'><w:r>`)
    .replace('</w:r>', '</w:r></w:fldSimple>');
  check(Buffer.byteLength(linkedXml) <= xml.length);
  xml.fill(32);
  xml.write(linkedXml);
  for (const offset of [local + 14, central + 16]) zip.writeUInt32LE(crc32(xml), offset);
  return { linked, macro };
}

function probe() {
  // The bundled probe uses the identical child policy to verify socket denial,
  // private file access, cleared sentinel and restricted process creation.
  const cwd = mkdtempSync('/tmp/mindsprout-');
  writeFileSync(join(cwd, 'allowed'), 'ok');
  writeFileSync('/tmp/unrelated', 'private', { flag: 'wx' });
  symlinkSync('../unrelated', join(cwd, 'indirect'));
  const test = spawnSync('/opt/material/probe', [], {
    cwd,
    env: { MATERIAL_SENTINEL: 'private' },
    stdio: 'ignore',
  });
  check(test.status === 0 && readFileSync(join(cwd, 'written'), 'utf8') === 'ok');
  rmSync(cwd, { recursive: true });
  rmSync('/tmp/unrelated');
}

async function verifyIsolation(readMaterial, corpus) {
  probe();
  const { linked, macro } = challengeSources(corpus);
  const signal = new AbortController().signal;
  const refusal = await readMaterial(macro, signal).then(
    () => null,
    (error) => error,
  );
  check(
    refusal?.status === 422 &&
      refusal.code === 'unsupported-material' &&
      refusal.message === refusal.code,
  );
  check(!residue().length);
  const { input } = await readMaterial(linked, signal);
  checkText(
    linked.filename,
    input.parts.filter((part) => part.kind !== 'image'),
  );
  check(input.parts.some((p) => p.kind === 'image') && !residue().length);
}

// Only observe launches and interrupt real jobs. Neither the supervisor, its
// timers nor the filesystem are replaced by a test implementation.
function observe(onLaunch) {
  return {
    root: workspace,
    rm,
    statfs,
    kill: process.kill.bind(process),
    spawn(path, args, options) {
      check(path === '/opt/material/launch' && options.detached);
      check(Object.keys(options.env).length === 0 && options.stdio === 'ignore');
      const child = spawn(path, args, options);
      onLaunch(child);
      return child;
    },
  };
}

function gone(pid) {
  check(Number.isInteger(pid) && pid > 1);
  try {
    process.kill(-pid, 0);
  } catch (error) {
    return error.code === 'ESRCH';
  }
  return false;
}

export function verifyInterruption({ aborted, signal, residue, elapsed, error }) {
  check(signal === 'SIGKILL' && residue.length === 0);
  if (aborted) {
    // A timeout can surface as AbortError after the caller disconnects.
    // Require cancellation in the first half of the real production deadline.
    check(elapsed >= 0 && elapsed < 30_000);
    check(error?.name === 'AbortError' && error.message === 'Aborted');
  } else {
    // setTimeout uses millisecond ticks. Allow one tick at the deadline.
    check(elapsed >= 59_999 && elapsed < 90_000);
    check(
      error?.status === 422 && error.code === 'conversion-failed' && error.message === error.code,
    );
  }
  return true;
}

async function interrupt(readMaterial, source, aborted) {
  const controller = new AbortController();
  let child;
  const host = observe((job) => {
    check(!child && job.kill('SIGSTOP'));
    child = job;
    if (aborted) job.once('spawn', () => controller.abort('private cancellation'));
  });
  const start = performance.now();
  // Fail the container itself if a broken supervisor never reaps the stopped job.
  const watchdog = setTimeout(() => process.exit(1), 90_000);
  const error = await readMaterial(source, controller.signal, host).then(
    () => null,
    (err) => err,
  );
  clearTimeout(watchdog);
  check(gone(child.pid));
  verifyInterruption({
    aborted,
    signal: child.signalCode,
    residue: residue(),
    elapsed: performance.now() - start,
    error,
  });
}

// Interrupt immediately after Writer exits, before any PDF work or cleanup.
// This leaves the original, profile and output from a real job in the tmpfs.
async function crash(readMaterial, source) {
  const host = observe((job) => {
    job.once('close', (code) => {
      check(code === 0 && gone(job.pid));
      process.kill(process.pid, 'SIGKILL');
    });
  });
  await readMaterial(source, new AbortController().signal, host);
  throw Error('expected interruption');
}

async function restart(readMaterial, source) {
  const worker = spawnSync(process.execPath, [import.meta.filename, 'interrupt'], {
    stdio: 'ignore',
    timeout: 90_000,
    killSignal: 'SIGKILL',
  });
  check(!worker.error && worker.signal === 'SIGKILL');
  const dirs = residue();
  check(dirs.length === 1 && /^mindsprout-convert-[a-zA-Z0-9]{6}$/u.test(dirs[0]));
  const names = readdirSync(join(workspace, dirs[0]));
  for (const expected of ['source.doc', 'source.pdf', 'profile']) check(names.includes(expected));
  let launched = false;
  const host = observe(() => {
    check(!residue().includes(dirs[0]));
    launched = true;
  });
  await readMaterial(source, new AbortController().signal, host);
  check(launched && !residue().length);
}

async function run() {
  check(
    process.platform === 'linux' &&
      process.getuid() === 10001 &&
      import.meta.filename === '/qualification/reader.mjs',
  );
  // The Docker build emits this module alongside the digest. The driver has
  // no import path into the host's TypeScript sources or development packages.
  const installed = join(process.cwd(), 'material');
  check(
    readFileSync(join(installed, 'reader.sha256'), 'utf8').trim() ===
      hash(readFileSync(import.meta.filename)),
  );
  const { readMaterial } = await import(join(installed, 'infrastructure/material-reader.js'));
  const corpus = readCorpus('/qualification/intake');
  const { source: word } = corpus.find(({ entry }) => entry.file === '14.doc');
  if (process.argv[2] === 'interrupt') return crash(readMaterial, word);
  check(!residue().length);
  await restart(readMaterial, word);
  await verifyIsolation(readMaterial, corpus);
  await interrupt(readMaterial, word, true);
  await interrupt(readMaterial, word, false);
  for (const { entry, source } of corpus) {
    const read = async () => {
      const result = await readMaterial(source, new AbortController().signal);
      check(!residue().length);
      return result;
    };
    const first = await read();
    verifyReading(entry, first);
    check(isDeepStrictEqual(first, await read()));
  }
  process.stdout.write('reader complete\n');
}

if (import.meta.main) {
  try {
    await run();
  } catch {
    process.stderr.write('reader qualification failed\n');
    process.exitCode = 1;
  }
}
