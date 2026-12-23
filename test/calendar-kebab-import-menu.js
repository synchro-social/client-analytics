'use strict';

const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');

function ok(condition, message) {
  if (!condition) {
    console.error(message);
    process.exit(1);
  }
}

const menuStart = source.indexOf('<div class="cal-kebab-menu" id="calKebabMenu" hidden>');
ok(menuStart >= 0, 'Calendar kebab menu markup is missing.');

const menuEnd = source.indexOf('</div>\n                </div>`', menuStart);
ok(menuEnd > menuStart, 'Calendar kebab menu template end could not be found.');

const menu = source.slice(menuStart, menuEnd);
ok(menu.includes('YouTube title review'), 'Calendar kebab menu is missing YouTube title review.');
ok(menu.includes('>Caption prompt</button>'), 'Calendar kebab should label the caption prompt action without Edit.');
ok(menu.includes('>Platform</button>'), 'Calendar kebab should label the platform action without Edit.');
ok(!menu.includes('>Edit caption prompt</button>'), 'Calendar kebab should not say Edit caption prompt.');
ok(!menu.includes('>Edit platforms</button>'), 'Calendar kebab should not say Edit platforms.');
ok(source.includes('<h3>Platform</h3>'), 'Platform modal title should match the simplified menu label.');
ok(!source.includes('<h3>Edit platforms</h3>'), 'Platform modal title should not say Edit platforms.');

// Import left the menu and Select came in (OPEN_REPAIRS 885), right before Caption prompt (OPEN_REPAIRS 892).
ok(!/import/i.test(menu.replace(/\$\{[^}]*\}/g, '')), 'Import must not be in More options.');
ok(!source.includes('_calToggleImportActions'), 'the Import group of the menu is gone with its handler.');
ok(menu.indexOf('calCopyShareLink') < menu.indexOf('_calOpenCaptionPromptModal') && !/<button/.test(menu.slice(0, menu.indexOf('calCopyShareLink')).replace(/<button[^>]*$/, '').replace(/^[\s\S]*id="calKebabMenu"/, '')), 'Share with client is the first row of More options.');
ok(/\$\{selectItemHtml\}\s*<button[^>]*_calOpenCaptionPromptModal/.test(menu), 'Select sits right before Caption prompt.');
ok(/const selectItemHtml = quietBar[\s\S]{0,300}data-select-action="archive"[\s\S]{0,900}Select cards<\/button>/.test(source), 'the Select row starts picking several cards.');
// Import from Linear and Bulk Linear sync were retired in B2 (2026-09-23):
// they read the dead linear-subissues webhook. Neither may come back.
ok(!menu.includes('Import from Linear'), 'Import from Linear must not be in the kebab (retired in B2).');
ok(!menu.includes('Bulk Linear sync'), 'Bulk Linear sync must not be in the kebab (retired in B2).');

console.log('Calendar More options: Share first, Select before Caption prompt, no Import.');
