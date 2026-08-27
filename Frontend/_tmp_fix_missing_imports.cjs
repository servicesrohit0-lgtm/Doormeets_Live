const fs = require('fs');
const { execSync } = require('child_process');

const files = execSync('grep -rl "FaRupeeSign" src/', { cwd: __dirname, encoding: 'utf8' })
  .split('\n').map(s => s.trim()).filter(Boolean);

let fixed = 0, alreadyOk = 0;

for (const rel of files) {
  let src = fs.readFileSync(rel, 'utf8');
  const usesCRLF = src.includes('\r\n');
  const nl = usesCRLF ? '\r\n' : '\n';

  // Already has a react-icons/fa import somewhere? If it lacks FaRupeeSign specifically, add it there.
  const faImportRe = /import\s*\{([^}]*)\}\s*from\s*(['"])react-icons\/fa\2;?/;
  if (faImportRe.test(src)) {
    if (!/import[^;]*\{[^}]*FaRupeeSign[^}]*\}[^;]*from\s*['"]react-icons\/fa['"]/.test(src)) {
      src = src.replace(faImportRe, (m, names, q) => {
        const parts = names.split(',').map(s => s.trim()).filter(Boolean);
        if (!parts.includes('FaRupeeSign')) parts.push('FaRupeeSign');
        return `import { ${parts.join(', ')} } from ${q}react-icons/fa${q};`;
      });
      fs.writeFileSync(rel, src, 'utf8');
      fixed++;
    } else {
      alreadyOk++;
    }
    continue;
  }

  // No fa import at all yet — insert a fresh line after the last top-of-file import statement.
  const lines = src.split(/\r\n|\n/);
  let lastImportIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*import\s.*from\s*['"]/.test(lines[i])) lastImportIdx = i;
    else if (lastImportIdx >= 0 && lines[i].trim() !== '' && !/^\s*import\s/.test(lines[i])) break;
  }
  if (lastImportIdx === -1) {
    console.log('NO IMPORT LINE FOUND, SKIPPING:', rel);
    continue;
  }
  lines.splice(lastImportIdx + 1, 0, `import { FaRupeeSign } from 'react-icons/fa';`);
  fs.writeFileSync(rel, lines.join(nl), 'utf8');
  fixed++;
}

console.log(`Fixed: ${fixed}, already ok: ${alreadyOk}, total scanned: ${files.length}`);
