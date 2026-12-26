/* STAFF-PHONE-RULES:BEGIN
 * Artifact controller, transplanted verbatim into the staff phone bar fragment.
 * Native controls and handlers survive: only their phone presentation moves.
 */
(function () {
    const phone = matchMedia('(max-width: 767px)');
    let dispose = null;
    function start() {
        if (dispose) { dispose(); dispose = null; }
        if (!phone.matches || document.documentElement.classList.contains('boot-client')
            || document.body.matches('.intake-mode, .onboarding-mode')) return;
        const html = document.documentElement;
        html.classList.add('sv-staff-phone');
        const moves = new Map(), labels = new Map(), overlays = new Map(), actionListeners = [], legacyHeads = new Set(), retries = new Map(), sheets = new Map();
        let lastTrigger = null, locked = null, queued = false, touch = null, cardsDirty = true;
        // Discover both semantic dialogs and the app's older floating surfaces.
        // A tooltip is explanatory, and never locks its underlying screen.
        const candidates = '.cal-lightbox.open, .kasper-lightbox.open, dialog[open], [aria-modal="true"], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [class*="-overlay"], [class*="-popup"], [class*="-popover"], [class*="-menu"], [class*="-dropdown"], .prod-pop, .prod-cmd-bd, .cal-card-color-picker, .sv-client-pop, #svJump:not([hidden])';
        function shown(el) {
            // These are inline card affordances, not an open menu or modal.
            if (el.matches('.cal-review-video-overlay, .cal-card-select-overlay, .kasper-hero-poster-overlay')) return false;
            // #svp is the new phone interface: it keeps its own sheets and scrolling.
            if (!el.isConnected || el.closest('dialog:not([open]), [hidden], #svp')) return false;
            const css = getComputedStyle(el);
            // Most "menu" class names are inline labels or closed surfaces.
            // Reject them before a geometry read can force a page-wide layout.
            if (css.pointerEvents === 'none' || css.display === 'none'
                || !el.matches('dialog[open]') && !/^(fixed|absolute)$/.test(css.position)
                || css.opacity === '0' && !el.matches('.open, .active, .is-open, dialog[open]')) return false;
            if (!(el.checkVisibility ? el.checkVisibility({ checkVisibilityCSS: true }) : el.getClientRects().length && css.visibility === 'visible')) return false;   // checkVisibility: not in Safari before 17.4
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        }
        function move(el, parent) {
            if (!moves.has(el)) moves.set(el, { parent: el.parentNode, next: el.nextSibling });
            parent.append(el);
        }
        function topSurface(roots) {
            const modal = roots.filter(el => el.matches('dialog[open]')).at(-1);
            if (modal) roots = roots.filter(el => el === modal || modal.contains(el));
            const leaves = roots.filter(el => !roots.some(other => el !== other && el.contains(other)));
            return leaves.sort((a, b) => (parseInt(getComputedStyle(b).zIndex) || 0) - (parseInt(getComputedStyle(a).zIndex) || 0))[0];
        }
        function cards() {
            document.querySelectorAll('#calView .cal-card:not(.thumb-grid-card), #sxrView .cal-card:not(.thumb-grid-card)').forEach(card => {
                const thumb = card.querySelector('.cal-card-thumb');
                if (!thumb) return;
                let tools = thumb.querySelector('.sv-phone-card-tools');
                if (!tools) {
                    tools = document.createElement('div'); tools.className = 'sv-phone-card-tools';
                    tools.innerHTML = '<div class="sv-phone-card-primary"></div><div class="sv-phone-card-secondary"></div><dialog class="sv-phone-card-menu"><div class="sv-phone-card-head"><strong>Card actions</strong><button type="button" aria-label="Close card actions">Close</button></div><div class="sv-phone-card-body"></div></dialog>';
                    thumb.append(tools);
                    const menu = tools.querySelector('dialog'), primary = tools.firstElementChild;
                    const more = document.createElement('button'); more.type = 'button'; more.className = 'sv-phone-card-more';
                    more.setAttribute('aria-label', 'More card actions'); more.setAttribute('aria-haspopup', 'dialog'); more.setAttribute('aria-expanded', 'false');
                    more.innerHTML = '<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><circle cx="4" cy="10" r="1.5"/><circle cx="10" cy="10" r="1.5"/><circle cx="16" cy="10" r="1.5"/></svg>';
                    primary.append(more);
                    more.onclick = event => { event.stopPropagation(); menu.showModal(); more.setAttribute('aria-expanded', 'true'); };
                    menu.querySelector('button').onclick = event => { event.stopPropagation(); menu.close(); };
                    menu.addEventListener('close', () => { more.setAttribute('aria-expanded', 'false'); if (more.isConnected) more.focus({preventScroll:true}); });
                    menu.addEventListener('click', event => { event.stopPropagation(); if (event.target === menu) menu.close(); });
                }
                const primary = tools.querySelector('.sv-phone-card-primary'), secondary = tools.querySelector('.sv-phone-card-secondary');
                const menu = tools.querySelector('dialog'), body = menu.querySelector('.sv-phone-card-body'), more = primary.querySelector('.sv-phone-card-more');
                // The native thumbnail subtree is retained, including native
                // callbacks. Archive is intentionally available only after More.
                card.querySelectorAll('.cal-card-platforms, .cal-card-color-tag').forEach(el => {
                    if (el.parentNode !== primary) { move(el, primary); primary.append(more); }
                });
                card.querySelectorAll('.cal-linear-pile, .cal-smm-warn-overlay').forEach(el => {
                    const target = el.matches('.cal-linear-pile') && !card.querySelector('.cal-card-platforms, .cal-smm-warn-overlay') ? primary : secondary;
                    if (el.parentNode !== target) move(el, target);
                });
                card.querySelectorAll('.cal-card-link, .cal-card-hist, .cal-card-del').forEach(el => {
                    if (el.parentNode === body) return;
                    move(el, body);
                    const label = document.createElement('span'); label.className = 'sv-phone-action-label';
                    label.textContent = el.matches('.cal-card-del') ? 'Archive card' : el.matches('.cal-card-hist') ? 'History' : 'Copy a link to this card'; el.append(label);
                    const close = () => menu.close(); el.addEventListener('click', close, true); actionListeners.push([el, close]);
                });
                more.hidden = !body.childElementCount;
            });
            document.querySelectorAll('#calView .cal-cap-toggle, #sxrView .cal-cap-toggle').forEach(caption);
            for (const el of moves.keys()) if (!el.isConnected) moves.delete(el);
            for (const el of labels.keys()) if (!el.isConnected) labels.delete(el);
        }
        function caption(btn) {
            const label = btn.querySelector('.cal-cap-toggle-txt');
            if (!labels.has(btn)) labels.set(btn, { text: label?.textContent, tabindex: btn.getAttribute('tabindex'), aria: btn.getAttribute('aria-expanded') });
            const open = btn.classList.contains('is-expanded');
            const text = open ? 'Show less' : 'Show more';
            if (label && label.textContent !== text) label.textContent = text;
            if (btn.getAttribute('aria-expanded') !== String(open)) btn.setAttribute('aria-expanded', String(open));
            if (btn.tabIndex !== 0) btn.tabIndex = 0;
        }
        function legacyHead(menu) {
            if (!menu.matches('.kasper-more-menu') || menu.querySelector('.sv-phone-legacy-head')) return;
            const head = document.createElement('div'); head.className = 'sv-phone-legacy-head';
            head.innerHTML = '<strong>More</strong><button type="button" aria-label="Close More">Close</button>';
            head.querySelector('button').onclick = event => {
                event.stopPropagation();
                document.querySelector('[data-kasper-more-trigger]')?.click();
            };
            menu.prepend(head); legacyHeads.add(head);
        }
        function retryControls() {
            for (const el of retries.keys()) if (!el.isConnected) retries.delete(el);
            document.querySelectorAll('#calStaleNotice, #sxrStaleNotice').forEach(el => {
                if (retries.has(el)) return;
                const attrs = ['role', 'tabindex', 'data-tip'].map(key => [key, el.getAttribute(key)]);
                const key = event => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault(); el.click();
                };
                retries.set(el, { attrs, key });
                el.setAttribute('role', 'button'); el.tabIndex = 0; el.dataset.tip = 'Tap to retry';
                el.addEventListener('keydown', key);
            });
        }
        function lock() {
            for (const surface of sheets.keys()) if (!surface.isConnected) sheets.delete(surface);
            if (locked) return;
            locked = { x: scrollX, y: scrollY, styles: ['position', 'top', 'left', 'width'].map(key => [key, document.body.style.getPropertyValue(key), document.body.style.getPropertyPriority(key)]) };
            document.body.style.position = 'fixed';
            document.body.style.top = -locked.y + 'px';
            document.body.style.left = -locked.x + 'px';
            document.body.style.width = '100%';
            html.classList.add('sv-phone-locked');
        }
        function dismissSheet(surface) {
            if (!shown(surface)) return;
            if (surface.matches('dialog[open]')) { surface.close(); return; }
            if (surface.matches('.cal-fld-status-menu')) {
                if (window._calOpenStatusMenu?.el === surface) { window._calCloseStatusMenu(); return; }
                if (window._sxrOpenStatusMenu?.el === surface) { window._sxrCloseStatusMenu(); return; }
            }
            // Legacy sheets retain their native outside-click state cleanup.
            document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: -1, clientY: -1 }));
            document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: -1, clientY: -1 }));
        }
        function sheetControl(surface) {
            if (sheets.has(surface)) return;
            const grip = getComputedStyle(surface, '::before');
            // Existing staff grab handles share this visual shape. A sheet
            // with a labelled header and no handle needs no extra chrome.
            if (grip.content === 'none' || parseFloat(grip.height) !== 4 || parseFloat(grip.width) < 30 || parseFloat(grip.width) > 40) return;
            const button = document.createElement('button');
            button.type = 'button'; button.className = 'sv-phone-sheet-handle';
            button.setAttribute('aria-label', 'Close sheet');
            button.innerHTML = '<span class="sv-phone-sheet-grip" aria-hidden="true"></span><span class="sv-phone-sheet-exit">Close</span>';
            let startY = null, suppressClick = false;
            button.addEventListener('pointerdown', event => {
                event.stopPropagation(); startY = event.clientY; suppressClick = false;
                if (event.isTrusted) button.setPointerCapture(event.pointerId);
            });
            button.addEventListener('pointerup', event => {
                event.stopPropagation();
                if (startY !== null) {
                    const distance = event.clientY - startY;
                    suppressClick = Math.abs(distance) > 8;
                    if (distance >= 64) { event.preventDefault(); dismissSheet(surface); }
                }
                startY = null;
            });
            button.addEventListener('pointercancel', () => { startY = null; });
            button.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); if (!suppressClick) dismissSheet(surface); suppressClick = false; });
            surface.classList.add('sv-phone-dismissable'); surface.prepend(button); sheets.set(surface, button);
        }
        function unlock() {
            if (!locked) return;
            const prior = locked; locked = null;
            html.classList.remove('sv-phone-locked');
            prior.styles.forEach(([key, value, priority]) => {
                if (value) document.body.style.setProperty(key, value, priority);
                else document.body.style.removeProperty(key);
            });
            window.scrollTo(prior.x, prior.y);
        }
        function sync() {
            queued = false;
            if (!html.classList.contains('sv-staff-phone')) return;
            if (cardsDirty) { cardsDirty = false; cards(); }
            retryControls();
            const active = [...document.querySelectorAll(candidates)].filter(shown);
            let returnTo = null;
            for (const [el, trigger] of overlays) if (!active.includes(el)) {
                returnTo = trigger; overlays.delete(el);
            }
            active.forEach(el => {
                legacyHead(el);
                sheetControl(el);
                if (!overlays.has(el)) {
                    const trigger = liveTrigger(lastTrigger)
                        || document.querySelector('[data-staff-menu="more"], #fphMoreBtn, .pocket-staff-more-btn, [data-kasper-more-trigger]');
                    overlays.set(el, trigger);
                }
            });
            if (active.length) lock(); else unlock();
            returnTo = liveTrigger(returnTo);
            // Native close handlers can repaint and focus their current
            // trigger before this observer runs. Preserve that deliberate
            // restoration, including a picker kept open across a resize.
            const focused = liveTrigger(document.activeElement);
            if (returnTo
                && (!focused || focused === document.body || focused === document.documentElement)
                && (!active.length || active.some(el => el.contains(returnTo)))) returnTo.focus({ preventScroll: true, focusVisible: window.svFocusByKey?.() });
        }
        function liveTrigger(trigger) {
            // Native pickers can repaint their trigger on opening and closing.
            // Follow its stable id so a disconnected old node cannot redirect
            // focus to the page's unrelated More button after native restore.
            const current = trigger?.isConnected ? trigger : trigger?.id ? document.getElementById(trigger.id) : null;
            return current && (current.checkVisibility ? current.checkVisibility() : current.getClientRects().length) ? current : null;
        }
        function schedule(records) {
            // Field sizing and popup movement do not change card tools. Avoid
            // re-scanning every card on each typed character or layout update.
            if (records) cardsDirty ||= records.some(record => {
                if (record.type === 'attributes') {
                    if (record.target.matches('.cal-cap-toggle')) caption(record.target);
                    return false;
                }
                const elements = [...record.addedNodes, ...record.removedNodes].filter(node => node.nodeType === 1);
                return record.type === 'childList' && elements.length > 0
                    && (record.target.closest?.('#calView, #sxrView')
                        || elements.some(node => node.matches('#calView, #sxrView') || node.querySelector('.cal-card')));
            });
            // Caption/field sizing cannot open or close a modal. Its label was
            // updated above; do not force geometry reads for every other popup.
            if (!cardsDirty && records?.length && records.every(record =>
                record.type === 'attributes' && record.target.matches('.cal-cap-toggle, .cal-cap-wrap, textarea')
                || record.type === 'childList' && record.target.closest?.('.cal-cap-toggle')
                    && [...record.addedNodes, ...record.removedNodes].every(node => node.nodeType !== 1))) return;
            // Under the new phone interface (400) right before the next picture: there a measurement in between makes a slow phone work out the page once more.
            if (!queued) { queued = true; html.classList.contains('svp-own') ? requestAnimationFrame(sync) : queueMicrotask(sync); }
        }
        function pointer(event) {
            const el = event.target.closest('button, a[href], input, textarea, [role="button"], [tabindex]');
            if (el) {
                const cardMenu = el.closest('.sv-phone-card-menu');
                lastTrigger = cardMenu ? cardMenu.closest('.cal-card')?.querySelector('.sv-phone-card-more') || el : el;
            }
        }
        function insideDialog(event) {
            const dialog = event.target;
            if (!dialog.matches?.('dialog[open]')) return;
            const r = dialog.getBoundingClientRect();
            // A native dialog's padding is INSIDE; its ::backdrop is OUTSIDE.
            // Both events target the dialog, so target equality cannot tell them apart.
            if (event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) event.stopImmediatePropagation();
        }
        function scroll(event, dx, dy) {
            if (!locked) return;
            const root = topSurface([...overlays.keys()].filter(shown));
            const point = event.touches?.[0] || event, rect = root?.getBoundingClientRect();
            if (!root?.contains(event.target) || point.clientX < rect.left || point.clientX > rect.right || point.clientY < rect.top || point.clientY > rect.bottom) { event.preventDefault(); return; }
            // Allow the popup's own scroll, but consume the gesture at its edge.
            // This also protects independently scrollable background workspaces.
            let el = event.target;
            while (el && root.contains(el)) {
                const css = getComputedStyle(el);
                if (dy && /auto|scroll/.test(css.overflowY) && el.scrollHeight > el.clientHeight
                    && (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1)) return;
                if (dx && /auto|scroll/.test(css.overflowX) && el.scrollWidth > el.clientWidth
                    && (dx < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1)) return;
                if (el === root) break;
                el = el.parentElement;
            }
            event.preventDefault();
        }
        const wheel = e => scroll(e, e.deltaX, e.deltaY);
        function escape(event) {
            if (event.key !== 'Escape') return;
            // These legacy pickers have native outside-click close handlers,
            // but did not have Escape. Use their state-clearing close paths.
            const top = topSurface([...overlays.keys()].filter(shown));
            if (top?.matches('.cal-card-color-picker') && typeof window._calCloseColorPicker === 'function') window._calCloseColorPicker();
            else if (top?.matches('.pin-selector-dropdown.open') && typeof window.closePinSelector === 'function') window.closePinSelector();
        }
        const touchStart = e => { const t = e.touches[0]; touch = t ? [t.clientX, t.clientY] : null; };
        const touchMove = e => {
            const t = e.touches[0];
            if (!t || !touch || e.touches.length > 1) return;
            scroll(e, touch[0] - t.clientX, touch[1] - t.clientY);
            touch = [t.clientX, t.clientY];
        };
        function viewport() {
            const vv = window.visualViewport;
            const height = (vv?.height || innerHeight) + 'px';
            const top = (vv?.offsetTop || 0) + 'px';
            // Ordinary scrolling does not change these dimensions. Rewriting
            // identical values wakes every layout observer on each touch.
            if (html.style.getPropertyValue('--sv-phone-vh') !== height) html.style.setProperty('--sv-phone-vh', height);
            if (html.style.getPropertyValue('--sv-phone-vtop') !== top) html.style.setProperty('--sv-phone-vtop', top);
            const field = document.activeElement;
            if (!field?.matches('input, textarea, [contenteditable="true"]')) return;
            requestAnimationFrame(() => {
                if (!field.isConnected || document.activeElement !== field) return;
                const rect = field.getBoundingClientRect(), top = (vv?.offsetTop || 0) + 16, bottom = top + (vv?.height || innerHeight) - 32;
                if (rect.bottom > bottom || rect.top < top) field.scrollIntoView({ block: 'center', behavior: 'instant' });
            });
        }
        const observer = new MutationObserver(records => { const old = records.filter(r => !r.target.closest?.('#svp')); if (old.length) schedule(old); });
        observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'class', 'hidden', 'style'] });
        document.addEventListener('pointerdown', pointer, true);
        document.addEventListener('click', insideDialog, true);
        document.addEventListener('keydown', escape);
        document.addEventListener('wheel', wheel, { capture: true, passive: false });
        document.addEventListener('touchstart', touchStart, { capture: true, passive: true });
        document.addEventListener('touchmove', touchMove, { capture: true, passive: false });
        document.addEventListener('focusin', viewport);
        window.visualViewport?.addEventListener('resize', viewport);
        window.visualViewport?.addEventListener('scroll', viewport);
        viewport(); sync();
        dispose = () => {
            observer.disconnect(); unlock();
            document.removeEventListener('pointerdown', pointer, true);
            document.removeEventListener('click', insideDialog, true);
            document.removeEventListener('keydown', escape);
            document.removeEventListener('wheel', wheel, true);
            document.removeEventListener('touchstart', touchStart, true);
            document.removeEventListener('touchmove', touchMove, true);
            document.removeEventListener('focusin', viewport);
            window.visualViewport?.removeEventListener('resize', viewport);
            window.visualViewport?.removeEventListener('scroll', viewport);
            // Reverse insertion order restores sibling order even when adjacent
            // controls were moved into one row. No clone loses a native listener.
            [...moves].reverse().forEach(([el, prior]) => {
                if (el.isConnected && prior.parent.isConnected) prior.parent.insertBefore(el, prior.next?.parentNode === prior.parent ? prior.next : null);
            });
            labels.forEach((prior, btn) => {
                if (!btn.isConnected) return;
                const text = btn.querySelector('.cal-cap-toggle-txt'); if (text) text.textContent = prior.text;
                for (const [key, value] of [['tabindex', prior.tabindex], ['aria-expanded', prior.aria]]) {
                    if (value === null) btn.removeAttribute(key); else btn.setAttribute(key, value);
                }
            });
            actionListeners.forEach(([el, listener]) => el.removeEventListener('click', listener, true));
            sheets.forEach((button, surface) => { button.remove(); surface.classList.remove('sv-phone-dismissable'); });
            legacyHeads.forEach(el => el.remove());
            retries.forEach(({ attrs, key }, el) => {
                el.removeEventListener('keydown', key);
                attrs.forEach(([name, value]) => value === null ? el.removeAttribute(name) : el.setAttribute(name, value));
            });
            document.querySelectorAll('.sv-phone-action-label').forEach(el => el.remove());
            document.querySelectorAll('.sv-phone-card-tools').forEach(el => el.remove());
            html.classList.remove('sv-staff-phone');
            html.style.removeProperty('--sv-phone-vh'); html.style.removeProperty('--sv-phone-vtop');
        };
    }
    phone.addEventListener('change', start);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
/* STAFF-PHONE-RULES:END */
