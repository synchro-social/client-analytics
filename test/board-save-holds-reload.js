// A save from Kasper's or Alfred's board in flight must hold back the update self-reload.
const fs = require('fs');
const kasper = fs.readFileSync('src/index/305-core-kasper-shared.js.part', 'utf8');
const footer = fs.readFileSync('src/index/350-footer.html.part', 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL ' + m); } };
ok(/window\.svKasperSaveBusy\s*=/.test(kasper), 'busy hook defined');
ok(/window\.svKasperSaveBusy = \(\) => _kasperSending\(\)/.test(kasper) && /const saved = _kasperBusyStart\(item\.post\.id\);/.test(kasper), 'every card save counts as open until it ends (306)');
ok(/svKasperSaveBusy\(\)/.test(footer), 'wouldLoseWork checks the board hook');
console.log(bad ? 'FAILED' : 'ok');
process.exit(bad ? 1 : 0);
