import net from 'node:net';
import { spawn } from 'node:child_process';

const proxyPort = Number(process.env.CALENDAR_PROXY_PORT || 8787);
const forwardedArgs = process.argv.slice(2);

const proxyAlreadyRunning = await isPortOpen(proxyPort);
let proxyProcess = null;

if (!proxyAlreadyRunning) {
  proxyProcess = runCommand('npm run calendar-proxy');
}

const expoProcess = runCommand(`npx expo start --web ${forwardedArgs.map(quoteForShell).join(' ')}`.trim());

const shutdown = () => {
  terminateProcess(expoProcess);
  if (proxyProcess) {
    terminateProcess(proxyProcess);
  }
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

expoProcess.on('exit', (code) => {
  if (proxyProcess) {
    terminateProcess(proxyProcess);
  }
  process.exit(code ?? 0);
});

if (proxyProcess) {
  proxyProcess.on('exit', (code) => {
    if (code && code !== 0) {
      console.warn(
        `Calendar proxy exited with code ${code}. Direct web calendar fallback may be unavailable.`,
      );
    }
  });
}

function runCommand(command) {
  if (process.platform === 'win32') {
    return spawn('cmd.exe', ['/d', '/s', '/c', command], {
      stdio: 'inherit',
      windowsHide: false,
    });
  }

  return spawn('sh', ['-lc', command], {
    stdio: 'inherit',
  });
}

function terminateProcess(child) {
  if (!child || child.killed) {
    return;
  }

  if (process.platform === 'win32') {
    spawn('cmd.exe', ['/d', '/s', '/c', `taskkill /PID ${child.pid} /T /F`], {
      stdio: 'ignore',
      windowsHide: true,
    });
    return;
  }

  child.kill('SIGTERM');
}

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = new net.Socket();

    socket.setTimeout(500);

    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });

    const handleFailure = () => {
      socket.destroy();
      resolve(false);
    };

    socket.once('timeout', handleFailure);
    socket.once('error', handleFailure);
    socket.connect(port, '127.0.0.1');
  });
}

function quoteForShell(value) {
  if (!value) {
    return '""';
  }

  if (process.platform === 'win32') {
    return /\s/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value;
  }

  return /[\s'"]/g.test(value) ? `'${value.replace(/'/g, `'\\''`)}'` : value;
}
