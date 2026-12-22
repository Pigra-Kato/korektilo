import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');
const desktopResources = path.resolve(pkgRoot, '../../apps/desktop/resources');
const ltDir = path.join(desktopResources, 'lt');
const ltLibsDir = path.join(ltDir, 'libs');
const jreDir = path.join(desktopResources, 'jre');

const skipJre = process.argv.includes('--skip-jre');
const skipLt = process.argv.includes('--skip-lt');

function run(cmd, args, cwd = pkgRoot) {
  console.log(`> ${cmd} ${args.join(' ')}`);
  const useShell = process.platform === 'win32';
  const safeArgs = useShell
    ? args.map((a) => (a.includes(' ') ? `"${a}"` : a))
    : args;
  execFileSync(cmd, safeArgs, { cwd, stdio: 'inherit', shell: useShell });
}

if (!skipLt) {
  fs.rmSync(ltDir, { recursive: true, force: true });
  fs.mkdirSync(ltLibsDir, { recursive: true });

  // Pull languagetool-server + language-eo + dependencies from Maven Central
  run('mvn', [
    '-B',
    '-q',
    'dependency:copy-dependencies',
    `-DoutputDirectory=${ltLibsDir}`,
  ]);

  // Write minimal local-only LanguageTool server properties
  fs.writeFileSync(
    path.join(ltDir, 'server.properties'),
    [
      'maxTextLength=50000',
      'maxCheckTimeMillis=5000',
      'maxCheckThreads=4',
      'cacheSize=500',
      'cacheTTLSeconds=300',
    ].join('\n') + '\n',
  );
  console.log(`Assembled Esperanto LanguageTool server JARs in ${ltLibsDir}`);
}

if (!skipJre) {
  fs.rmSync(jreDir, { recursive: true, force: true });
  fs.mkdirSync(desktopResources, { recursive: true });

  // Build a minimal, self-contained JRE (~45–60 MB) with jlink so end users need neither Java nor Docker
  const modules = [
    'java.base',
    'java.logging',
    'java.xml',
    'java.naming',
    'java.sql',
    'java.management',
    'java.desktop',
    'java.net.http',
    'jdk.httpserver',
    'jdk.unsupported',
    'jdk.crypto.ec',
  ].join(',');

  run('jlink', [
    '--add-modules', modules,
    '--strip-debug',
    '--no-man-pages',
    '--no-header-files',
    '--compress=zip-6',
    '--output', jreDir,
  ]);
  console.log(`Built minimal bundled JRE in ${jreDir}`);
}
