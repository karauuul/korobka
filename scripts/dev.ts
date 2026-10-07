// npm run dev: сервер (node --watch) і Vite разом. npm на Windows запускає скрипти через cmd, де «&» послідовний.
// Ctrl+C отримують усі процеси консолі, тож окремо зупиняти дочірні не треба. Аргументи йдуть у Vite: npm run dev -- --port 5174
import { spawn } from 'node:child_process';

spawn(process.execPath, ['--run', 'dev:server'], { stdio: 'inherit' });
spawn(process.execPath, ['--run', 'dev:client', '--', ...process.argv.slice(2)], { stdio: 'inherit' });
