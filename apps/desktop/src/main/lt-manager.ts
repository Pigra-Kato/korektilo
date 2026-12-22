import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { DEFAULT_LT_URL, isLanguageToolAvailable, resetLanguageToolProbeCache } from '@korektilo/eo-core';

export interface LtServerStatus {
  running: boolean;
  bundled: boolean;
  port: number;
  error?: string;
}

export class LanguageToolManager {
  private proc: ChildProcess | null = null;
  private status: LtServerStatus = { running: false, bundled: false, port: 8010 };

  private resolveResourcesRoot(): string {
    // In packaged Electron builds, extraResources live under process.resourcesPath
    if (app.isPackaged) {
      return process.resourcesPath;
    }
    // In local development, look inside apps/desktop/resources
    return path.resolve(__dirname, '../../resources');
  }

  private findJavaBinary(resourcesRoot: string): string | null {
    const exe = process.platform === 'win32' ? 'java.exe' : 'java';
    const bundled = path.join(resourcesRoot, 'jre', 'bin', exe);
    if (fs.existsSync(bundled)) return bundled;
    // Allow fallback to system Java in dev mode only
    return 'java';
  }

  async start(): Promise<LtServerStatus> {
    if (this.proc) return this.status;

    const resourcesRoot = this.resolveResourcesRoot();
    const ltLibsDir = path.join(resourcesRoot, 'lt', 'libs');
    const configPath = path.join(resourcesRoot, 'lt', 'server.properties');

    if (!fs.existsSync(ltLibsDir)) {
      this.status = {
        running: false,
        bundled: false,
        port: 8010,
        error: 'Bundled LanguageTool JARs not found; using built-in local engine.',
      };
      return this.status;
    }

    const javaBin = this.findJavaBinary(resourcesRoot);
    if (!javaBin) {
      this.status = {
        running: false,
        bundled: false,
        port: 8010,
        error: 'Java runtime not found; using built-in local engine.',
      };
      return this.status;
    }

    const classpath = path.join(ltLibsDir, '*');
    const args = [
      '-Xms64m',
      '-Xmx384m',
      '-cp',
      classpath,
      'org.languagetool.server.HTTPServer',
      '--port',
      '8010',
      '--allow-origin',
      '*',
    ];

    if (fs.existsSync(configPath)) {
      args.push('--config', configPath);
    }

    try {
      const child = spawn(javaBin, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      this.proc = child;
      this.status = { running: false, bundled: true, port: 8010 };

      child.on('exit', () => {
        this.proc = null;
        this.status = { ...this.status, running: false };
        resetLanguageToolProbeCache();
      });

      child.on('error', (err) => {
        this.proc = null;
        this.status = { running: false, bundled: true, port: 8010, error: err.message };
        resetLanguageToolProbeCache();
      });

      // Wait briefly for localhost:8010 to come online (up to ~10 seconds)
      for (let attempt = 0; attempt < 25; attempt++) {
        await new Promise((r) => setTimeout(r, 400));
        resetLanguageToolProbeCache();
        const ok = await isLanguageToolAvailable(DEFAULT_LT_URL, 500);
        if (ok) {
          this.status = { running: true, bundled: true, port: 8010 };
          return this.status;
        }
        if (!this.proc) break;
      }

      return this.status;
    } catch (err) {
      this.status = {
        running: false,
        bundled: true,
        port: 8010,
        error: err instanceof Error ? err.message : String(err),
      };
      return this.status;
    }
  }

  getStatus(): LtServerStatus {
    return { ...this.status };
  }

  stop(): void {
    if (!this.proc) return;
    try {
      this.proc.kill('SIGTERM');
    } catch {
      // Ignore already-exited process
    }
    this.proc = null;
    this.status = { ...this.status, running: false };
  }
}
