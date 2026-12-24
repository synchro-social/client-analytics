'use strict';
// The Files menu's Frame/raw folder is the newest batch that HAS a saved folder, so it must say
// which batch it came from (huddle 30 Nov: a new card seemed to show an old card's folder).
const fs = require('fs');
const path = require('path');
const org = fs.readFileSync(path.join(__dirname, '..', 'src/index/160-calendar-organize-ui.js.part'), 'utf8');
const tpl = fs.readFileSync(path.join(__dirname, '..', 'src/index/060-templates-filming.js.part'), 'utf8');
let n = 0;
function ok(c, m) { if (!c) { console.error('FAIL ' + m); process.exit(1); } n++; console.log('  ok  ' + m); }
ok(/entry\.urlFrom = _calFolderOrigin\(_calFramePickRow\(j\.frame\)\)/.test(org), 'the lookup keeps the batch name and date of the chosen Frame folder');
ok(/folder\[k\]\?\.from \? `<span class="cal-files-from">/.test(org), 'the menu row names the batch next to the label');
ok(/'other batch: '/.test(org) && /own\[kind\]/.test(org), 'the card\'s own batch comes first, and a folder of another batch says so');
ok(/Only batches with a saved folder are listed/.test(tpl), 'Templates says a newer batch with no saved folder is skipped');
console.log(`files-menu-folder-origin: ${n} checks passed`);
