#!/usr/bin/env node
/**
 * Offline entry point for the design-bench experiment.
 *
 * It never calls a model, a browser, a network or a credential. Live flags are
 * rejected outright. The only side effects are writing baseline.lock.json with
 * --freeze and an optional --out JSON file.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalJson, sha256 } from './canon.mjs';
import { buildLock, verifyLock } from './locks.mjs';
import {
  buildKeyboardControlManifest, buildModelStudyManifest, buildPathStudyManifest,
  modelEvaluationPacket, pathEvaluationPacket,
} from './manifest.mjs';
import { classifyPilotScores, validatePilotEvidence } from './pilot.mjs';
import { createCheckpoint } from './checkpoint.mjs';
import { checkExpectation, ingestCheckpoint } from './ingest.mjs';
import { assertOfflineArgs, runSmoke } from './validate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOCK_PATH = resolve(HERE, 'baseline.lock.json');

const HELP = `Usage: node scripts/design-bench/experiment/run.mjs [command]

Offline commands (no model, browser, network or credentials):
  --smoke              Validate both studies and run the offline smoke tests.
  --freeze             Write baseline.lock.json from the current frozen inputs.
  --force              Allow --freeze to replace a differing existing lock.
  --manifest <kind>    Print a manifest: model | path | keyboard.
  --packet <kind>      Print a blinded evaluation packet: model | path.
  --pilot <file>       Classify an existing pilot scores.json (read-only).
  --ingest <file>      Ingest a checkpoint request and verify its artifacts (read-only).
  --artifact-root <dir> Root for artifact paths (default: .).
  --json               Print machine-readable JSON for the selected command.
  --out <file>         Write the command result as JSON to a file.
  --help               Show this help.

Examples:
  node scripts/design-bench/experiment/run.mjs --smoke
  node scripts/design-bench/experiment/run.mjs --manifest keyboard --json
  node scripts/design-bench/experiment/run.mjs --pilot tmp/design-bench/keyboard-63-pilot/scores.json
  node scripts/design-bench/experiment/run.mjs --ingest scripts/design-bench/experiment/diagnostics/product-card.checkpoint.json --artifact-root . --json
`;

function parseArgs(argv) {
  const options = {
    smoke: false, freeze: false, force: false, json: false,
    manifest: null, packet: null, pilot: null, ingest: null, artifactRoot: null, out: null, help: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const [flag, inline] = argv[index].split('=');
    const value = () => {
      if (inline !== undefined) return inline;
      index++;
      if (index >= argv.length) throw new Error(`${flag} needs a value`);
      return argv[index];
    };
    switch (flag) {
      case '--smoke': options.smoke = true; break;
      case '--freeze': options.freeze = true; break;
      case '--force': options.force = true; break;
      case '--json': options.json = true; break;
      case '--help': options.help = true; break;
      case '--manifest': options.manifest = value(); break;
      case '--packet': options.packet = value(); break;
      case '--pilot': options.pilot = value(); break;
      case '--ingest': options.ingest = value(); break;
      case '--artifact-root': options.artifactRoot = value(); break;
      case '--out': options.out = value(); break;
      default: throw new Error(`unknown option: ${flag}`);
    }
  }
  return options;
}

function writeJson(path, value) {
  const target = resolve(path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  return target;
}

function freeze(options) {
  const lock = buildLock();
  if (existsSync(LOCK_PATH)) {
    const current = JSON.parse(readFileSync(LOCK_PATH, 'utf8'));
    const verified = verifyLock(current);
    if (verified.ok) return { path: LOCK_PATH, changed: false, sha256: sha256(canonicalJson(lock)) };
    if (!options.force) throw new Error('baseline.lock.json differs from the current frozen inputs; pass --force to refreeze');
  }
  writeJson(LOCK_PATH, lock);
  return { path: LOCK_PATH, changed: true, sha256: sha256(canonicalJson(lock)) };
}

function printSmoke(summary) {
  console.log(`voo design-bench experiment ${summary.experimentId}`);
  console.log(`briefs: ${summary.briefs.core} core + ${summary.briefs.extra} extra = ${summary.briefs.all}`);
  console.log(`planned runs: model ${summary.plannedRuns.modelStudy}, path ${summary.plannedRuns.pathStudy}`);
  for (const check of summary.checks) {
    console.log(`${check.ok ? 'PASS' : 'FAIL'} ${check.id}: ${check.detail}`);
  }
  console.log(`ok: ${summary.ok}`);
}

function main() {
  const argv = process.argv.slice(2);
  assertOfflineArgs(argv);
  const options = parseArgs(argv);
  if (options.help || argv.length === 0) {
    console.log(HELP);
    return;
  }
  const results = {};

  if (options.freeze) {
    results.freeze = freeze(options);
    if (!options.json) console.log(`baseline lock ${results.freeze.changed ? 'written' : 'already current'}: ${results.freeze.path} (sha256 ${results.freeze.sha256})`);
  }

  if (options.manifest) {
    const builders = { model: buildModelStudyManifest, path: buildPathStudyManifest, keyboard: buildKeyboardControlManifest };
    if (!builders[options.manifest]) throw new Error(`--manifest must be one of ${Object.keys(builders).join(', ')}`);
    results.manifest = builders[options.manifest]();
    if (!options.json) console.log(JSON.stringify(results.manifest, null, 2));
  }

  if (options.packet) {
    const builders = { model: modelEvaluationPacket, path: pathEvaluationPacket };
    if (!builders[options.packet]) throw new Error(`--packet must be one of ${Object.keys(builders).join(', ')}`);
    const manifest = options.packet === 'model' ? buildModelStudyManifest() : buildPathStudyManifest();
    results.packet = builders[options.packet](manifest);
    if (!options.json) console.log(JSON.stringify(results.packet, null, 2));
  }

  if (options.pilot) {
    const scores = JSON.parse(readFileSync(resolve(options.pilot), 'utf8'));
    const record = classifyPilotScores(scores, { source: options.pilot });
    const errors = validatePilotEvidence(record);
    results.pilot = { ok: errors.length === 0, errors, record };
    if (!options.json) console.log(JSON.stringify(results.pilot, null, 2));
    if (errors.length) process.exitCode = 1;
  }

  if (options.ingest) {
    const request = JSON.parse(readFileSync(resolve(options.ingest), 'utf8'));
    const { ingest = {}, expect = {}, ...fields } = request;
    const checkpoint = createCheckpoint(fields);
    const result = ingestCheckpoint(checkpoint, {
      ...ingest,
      artifactRoot: options.artifactRoot ?? ingest.artifactRoot ?? '.',
    });
    const expectationProblems = checkExpectation(result, expect);
    results.ingest = {
      command: ['node', 'scripts/design-bench/experiment/run.mjs', ...argv].join(' '),
      request: options.ingest,
      checkpointId: checkpoint.checkpointId,
      expectation: expect,
      expectationMet: expectationProblems.length === 0,
      expectationProblems,
      result,
    };
    if (!options.json) console.log(JSON.stringify(results.ingest, null, 2));
    if (expectationProblems.length) process.exitCode = 1;
  }

  if (options.smoke) {
    results.smoke = runSmoke();
    if (!options.json) printSmoke(results.smoke);
    if (!results.smoke.ok) process.exitCode = 1;
  }

  if (options.out) {
    const target = writeJson(options.out, results);
    if (!options.json) console.log(`wrote ${target}`);
  }
  if (options.json) console.log(JSON.stringify(results, null, 2));
}

try {
  main();
} catch (error) {
  console.error(`error: ${error.message}`);
  process.exitCode = 1;
}
