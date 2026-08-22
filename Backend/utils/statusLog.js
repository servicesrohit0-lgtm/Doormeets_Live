const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const RESET = '\x1b[0m';

const ok = (msg) => {
  process.stdout.write(`${GREEN}✓${RESET} ${msg}\n`);
};

const fail = (msg) => {
  process.stdout.write(`${RED}✗${RESET} ${msg}\n`);
};

module.exports = { ok, fail, GREEN, RED, RESET };
