import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');
const desktopResources = path.resolve(pkgRoot, '../../apps/desktop/resources');
const ltDir = path.join(desktopResources, 'lt');
const ltLibsDir = path.join(ltDir, 'libs');
const classesDir = path.join(pkgRoot, 'build-classes');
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
  fs.rmSync(classesDir, { recursive: true, force: true });
  fs.mkdirSync(ltLibsDir, { recursive: true });
  fs.mkdirSync(classesDir, { recursive: true });

  // 1. Pull Esperanto-only language-eo + core dependencies from Maven Central
  run('mvn', [
    '-B',
    '-q',
    'dependency:copy-dependencies',
    `-DoutputDirectory=${ltLibsDir}`,
  ]);

  // 2. Compile our lightweight Esperanto-only KorektiloServer.java
  const cp = path.join(ltLibsDir, '*');
  run('javac', [
    '-encoding', 'UTF-8',
    '-cp', cp,
    '-d', classesDir,
    path.join(pkgRoot, 'src', 'KorektiloServer.java'),
  ]);

  // 3. Package KorektiloServer.class into libs/korektilo-server.jar
  run('jar', [
    'cf',
    path.join(ltLibsDir, 'korektilo-server.jar'),
    '-C',
    classesDir,
    '.',
  ]);
  fs.rmSync(classesDir, { recursive: true, force: true });

  console.log(`Assembled Esperanto KorektiloServer + language-eo JARs in ${ltLibsDir}`);
}

if (!skipJre) {
  fs.rmSync(jreDir, { recursive: true, force: true });
  fs.mkdirSync(desktopResources, { recursive: true });

  const modules = [
    'java.base',
    'java.logging',
    'java.xml',
    'java.desktop',
    'jdk.httpserver',
    'jdk.unsupported',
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
