import { spawn } from 'node:child_process';

export interface Ran {
  code: number | null;
  out: string;
  err: string;
}

/**
 * Runs `docker` with an argument list and no shell, so nothing is ever
 * interpreted. Killed when it takes longer than [ms].
 */
export function docker(args: string[], ms: number): Promise<Ran> {
  return new Promise((resolve) => {
    const child = spawn('docker', args, { shell: false });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), ms);
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (err += d.toString()));
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: null, out, err: err + e.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, out: out.slice(0, 20_000), err: err.slice(0, 2000) });
    });
  });
}
