const fs = require('fs');
const path = require('path');

const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function ok(condition, message) {
  if (!condition) {
    console.error('FAIL:', message);
    process.exitCode = 1;
    return;
  }
  console.log('PASS:', message);
}

const start = index.indexOf('function openCalPreview(id)');
const end = index.indexOf('function closeCalPreview()', start);
const preview = start >= 0 && end > start ? index.slice(start, end) : '';

ok(preview.length > 0, 'Calendar month/week preview is present');
// Since the 18 Nov 2026 polish pass the preview shows a short link ("Open thumbnail", the address in the
// tooltip) through linkRow, which escapes the address for the href and the title, and leaves an empty field out.
ok(
  /linkRow\('Thumbnail', p\.thumbnail_url, 'Open thumbnail'\)/.test(preview)
    && /href="\$\{_calEscAttr\(v\)\}" target="_blank" rel="noopener" data-tip="\$\{_calEscAttr\(v\)\}"/.test(preview),
  'Calendar month/week preview shows thumbnail_url through the safe clickable-link renderer'
);
ok(
  preview.indexOf("linkRow('Video', p.asset_url") > 0 && preview.indexOf("linkRow('Video', p.asset_url") < preview.indexOf("linkRow('Thumbnail', p.thumbnail_url"),
  'the thumbnail link appears directly after the video link'
);
ok(/>Open in Sheet<\/button>/.test(preview) && !/Edit in Organizer/.test(preview), 'the button names the view as its tab does: Sheet');

if (!process.exitCode) console.log('calendar-preview-thumbnail-link checks passed');
