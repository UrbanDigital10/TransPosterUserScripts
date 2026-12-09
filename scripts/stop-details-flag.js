// ==UserScript==
// @name         TransPoster – תמרור 505
// @namespace    transposter.urban-digital.co.il
// @version      1.0.0
// @description  מוסיף לדף פרטי תחנה טאב "תמרור 505": דגל התחנה לפי נתוני ההפקה, עברית ושפה שנייה זו לצד זו, עם הפקת ראש תחנה ומדבקות שורה
// @match        https://transposter.urban-digital.co.il/Stops/Details/*
// @include      /^https?:\/\/localhost(:\d+)?\/Stops\/Details\/\d+/
// @run-at       document-idle
// @grant        none
// ==/UserScript==

/*
 * /ProductionData/Flag returns the same lines as flag production, including separate
 * pickup and drop-only visits. Each platform has its own flag and stop ID.
 * Display supplies the printed captions; the raw destination is kept for the row editor.
 */

(function () {
    'use strict';

    // ------------------------------------------------------------------ constants

    const PANE_ID = 'tp505-pane';
    const TAB_ID = 'tp505-tab';
    const STYLE_ID = 'tp505-styles';

    const URLS = {
        flag: id => `/ProductionData/Flag?id=${id}`,
        busIcon: '/areas/flag-builder/images/stop-head-bus.svg',

        // The GTFS explorer's table endpoint, the one generic reader the application offers
        // over GTFS. Any signed-in user may ask it; the flag builder's own pages may not.
        agencies: '/GtfsExplorer/Agencies/TableDate',

        // Named by the operator's number, the way the builder and the audit card name it
        operatorIcon: id => `/OperatorIcons/${id}.jpg`,

        // A special symbol is named by itself rather than by a number
        specialIcon: symbol => `/Flag/SpecialIcons/${symbol}.jpg`,
    };

    // Numeric FlagLineServiceType values on the flag production payload.
    const DROP_ONLY = 2;
    const STUDENTS = 4;

    const TEXT = {
        tabTitle: 'תמרור 505',
        loading: 'טוען את הדגל…',
        produceHead: 'הפק ראש תחנה',
        produceRow: 'הפק מדבקת שורה',
        producing: 'מפיק…',
        edit: 'שנה והפק',
        editTitle: 'פותח את בנאי הדגל בטאב חדש, מלא מראש בנתוני התחנה. שינוי שם לא נשמר לתיק התחנה.',
        noFlags: 'לא הוגדרו רציפים לתחנה הזו.',
        platformLabel: 'רציף',
        noRoutes: 'אין קווים בתחנה הזו, ולכן אין דגל להציג.',
        noRoutesForPlatform: 'אין קווים ברציף שנבחר.',
        missingTranslation: 'אין תרגום',
        loadFailed: 'טעינת נתוני הדגל נכשלה',
        produceFailed: 'ההפקה נכשלה',
        trying: span => `מנסה גובה ${span}…`,
        rowSpan: span => (span === 1 ? 'שורה אחת' : `${span} שורות`),
    };

    const CSS = `
        #${PANE_ID} { padding: 1rem 0; }

        #${PANE_ID} .tp505-bar {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: .75rem;
            margin-block-end: .75rem;
        }

        #${PANE_ID} .tp505-bar label { margin: 0; font-size: .85rem; }

        /* A screen too narrow for the four columns scrolls the flag rather than the page */
        #${PANE_ID} .tp505-scroll { overflow-x: auto; }

        /* The flag is a black board the cells sit on, so every gap between them reads as the
           black frame it is on the printed flag. */
        #${PANE_ID} .tp505-flag {
            display: grid;
            grid-template-columns: 6rem 7rem minmax(10ch, 1fr) minmax(10ch, 1fr) max-content;
            gap: 2px;
            padding: 2px;
            background: #000;
            max-width: 62rem;
            align-items: stretch;
        }

        #${PANE_ID} .tp505-cell {
            background: #ffc000;
            padding: .4rem .6rem;
            display: flex;
            flex-direction: column;
            justify-content: center;
            min-block-size: 2.9rem;
            overflow-wrap: anywhere;
        }

        /* The head prints white on the flag, and the bus square blue */
        #${PANE_ID} .tp505-cell.tp505-head { background: #fff; font-weight: 700; }
        #${PANE_ID} .tp505-cell.tp505-icon { background: #376fff; padding: .4rem; }
        #${PANE_ID} .tp505-icon img { inline-size: 100%; display: block; }

        /* The line numbers wrap across the cell the way they wrap across the printed strip,
           rather than stacking one per line - a strip of eight lines would be a tower. */
        #${PANE_ID} .tp505-num {
            flex-direction: row;
            flex-wrap: wrap;
            align-items: center;
            justify-content: center;
            gap: 0 .45rem;
            font-size: 1.2rem;
            font-weight: 700;
            text-align: center;
            line-height: 1.25;
        }

        /* The symbol square of the printed strip: white behind the operator's logo, exactly as
           the flag prints it and as the audit card shows it. */
        #${PANE_ID} .tp505-cell.tp505-operator {
            background: #fff;
            align-items: center;
            text-align: center;
            gap: .2rem;
            padding: .3rem;
        }

        #${PANE_ID} .tp505-operator img {
            max-inline-size: 100%;
            max-block-size: 2.4rem;
            object-fit: contain;
        }

        #${PANE_ID} .tp505-operator-name { font-size: .7rem; line-height: 1.2; }

        #${PANE_ID} .tp505-dest { font-weight: 600; }
        #${PANE_ID} .tp505-subdest { font-size: .8rem; font-weight: 400; }
        #${PANE_ID} .tp505-missing { font-size: .8rem; font-weight: 400; opacity: .7; }

        /* A cell with nothing to print in its language, in the application's own warning wash
           (color.css). It is laid on as a background IMAGE so that it tints whatever the cell
           already is - white on the head, yellow on a strip - instead of replacing it.
           The border carries the mark rather than the wash: over the strip's yellow the wash
           alone only deepens it, and reads as another shade of strip rather than as a flag. */
        #${PANE_ID} .tp505-cell.tp505-untranslated {
            background-image: linear-gradient(var(--app-warning, #ff5b5b33), var(--app-warning, #ff5b5b33));
            box-shadow: inset 0 0 0 2px var(--app-red, #ff6060);
        }

        /* The control column is white like the symbol column of a real flag, so it reads as
           part of the board rather than as a table glued to its side. */
        #${PANE_ID} .tp505-act {
            background: #fff;
            align-items: stretch;
            gap: .2rem;
            padding: .3rem;
        }

        #${PANE_ID} .tp505-act .tp-btn { inline-size: 100%; }
        #${PANE_ID} .tp505-note { font-size: .75rem; text-align: center; opacity: .7; }
    `;

    // ------------------------------------------------------------------ small helpers

    const distinct = values => [...new Set(values)];

    const alertBox = (kind, text) => tpCreate('div', `alert alert-${kind} py-2`, text);

    let agencyNamesPromise;

    const agencyNames = () => (agencyNamesPromise ??= loadAgencyNames().catch(error => {
        console.warn('[TransPoster]', 'שמות המפעילים לא נטענו', error);
        return new Map();
    }));

    async function loadAgencyNames() {
        const params = new URLSearchParams();

        params.set('draw', '1');
        params.set('start', '0');
        params.set('length', '500');

        ['Id', 'Name'].forEach((name, index) => {
            params.set(`columns[${index}][data]`, name);
            params.set(`columns[${index}][name]`, name);
            params.set(`columns[${index}][searchable]`, 'true');
            params.set(`columns[${index}][orderable]`, 'true');
            params.set(`columns[${index}][search][value]`, '');
            params.set(`columns[${index}][search][regex]`, 'false');
        });

        params.set('order[0][column]', '0');
        params.set('order[0][dir]', 'asc');

        const response = await fetch(URLS.agencies, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            body: params.toString(),
        });

        if (!response.ok) {
            throw new Error(String(response.status));
        }

        const { data } = await response.json();
        return new Map(data.map(row => [row.Id, row.Name]));
    }

    async function getJson(url) {
        const response = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } });

        if (!response.ok) {
            throw new Error(`${url} → ${response.status}`);
        }

        return response.json();
    }

    /** Mirrors StopDescHelper.GetAddressPart. */
    function getAddressPart(description, part) {
        const start = description.indexOf(part + ':');

        if (start === -1) {
            return null;
        }

        let rest = description.substring(start + part.length + 1);
        const next = rest.indexOf(':');

        if (next > 0) {
            const lastSpace = rest.substring(0, next).lastIndexOf(' ');
            rest = rest.substring(0, lastSpace > 0 ? lastSpace : next);
        }

        return rest.trim();
    }

    /** Mirrors PlatformHelper.ExtractPlatform: the "רציף:3" format first, then "name_3". */
    function extractPlatform(source) {
        if (!source || !source.trim()) {
            return null;
        }

        const token = (getAddressPart(source, TpFlagKeywords.he.platform) ?? source.split('_').pop() ?? '').trim();

        return token || null;
    }

    /** Mirrors RouteNumHelper.AsNumber: the line number, with a trailing Hebrew letter as a tenth. */
    function routeNumAsNumber(routeNum) {
        const match = /(\d{1,3})([א-ת])?/.exec(routeNum ?? '');

        if (!match) {
            return Number.MAX_SAFE_INTEGER;
        }

        const num = Number(match[1]);

        return match[2] ? num + (match[2].codePointAt(0) - 0x05d0 + 1) / 10 : num;
    }

    // The builder needs the mode so an edited strip keeps the same field locks.
    function destModeOf(route) {
        if (route.serviceType === DROP_ONLY) {
            return 'drop';
        }
        if (route.serviceType === STUDENTS) {
            return 'limited';
        }
        return route.color === 'ים' ? 'seasonal' : 'reg';
    }

    /** Regular lines first, then limited frequency, then drop-only. */
    const bucketOf = mode => (mode === 'drop' ? 2 : mode === 'limited' ? 1 : 0);

    function squareOf(route) {
        const symbol = route.display.symbol;
        if (symbol) {
            return { key: `symbol:${symbol}`, label: symbol === 'night' ? 'לילה' : symbol, icon: URLS.specialIcon(symbol) };
        }

        return { key: `agency:${route.agency ?? ''}`, agency: route.agency };
    }

    function destinationParts(line, languageField) {
        return { dest: line.dest?.[languageField] ?? '', subDest: line.subDest?.[languageField] ?? '' };
    }

    // The server has already chosen the lines. Combine their numbers only when they
    // belong on the same printed strip; drop-only and ordinary service stay distinct.
    function buildStrips(routes) {
        const strips = new Map();

        for (const route of routes) {
            const mode = destModeOf(route);

            const hebrew = destinationParts(route.display, 'hebrew');
            const square = squareOf(route);
            const key = JSON.stringify([bucketOf(mode), hebrew.dest, hebrew.subDest, square.key]);

            let strip = strips.get(key);

            if (!strip) {
                // The mode and the raw destination are kept for the flag builder, which is
                // handed the line as it is rather than as it prints: a caption fills a locked
                // field there, and turning the mode back to regular has to reveal the real
                // destination underneath. On a captioned strip the lines grouped together can
                // have had different destinations, and the first one stands for them - it is a
                // starting point for someone about to edit it, not a statement about the group.
                const raw = { hebrew: destinationParts(route, 'hebrew'), secondary: destinationParts(route, 'translation') };
                const secondary = destinationParts(route.display, 'translation');
                strip = { bucket: bucketOf(mode), mode, square, hebrew, secondary, raw, routes: [] };
                strips.set(key, strip);
            }

            strip.routes.push(route.routeNum);
        }

        for (const strip of strips.values()) {
            strip.routes = distinct(strip.routes).sort((a, b) => routeNumAsNumber(a) - routeNumAsNumber(b));
        }

        return [...strips.values()].sort((a, b) =>
            a.bucket - b.bucket || routeNumAsNumber(a.routes[0]) - routeNumAsNumber(b.routes[0]));
    }

    // ------------------------------------------------------------------ handing a part over

    /**
     * Where a part goes to be changed before it is printed. The builder is a scratch surface -
     * it stores nothing and saves nothing - which is what makes it the right place for "the
     * same as the station, but different": the line that is about to change its destination,
     * the stop that is about to be renamed. None of that is true of the station yet, and
     * editing it here must never look like editing the station file.
     */
    const BUILDER_PAGE = { header: '/FlagBuilder/Header', row: '/FlagBuilder/Row' };

    const HANDOFF_KEY = 'transposter-userscripts:builder-handoff';

    // A handoff is consumed by the very next builder page to open. Anything older than this was
    // left behind - a blocked popup, a tab closed on the way - and must not fill a form someone
    // opened for their own reasons a while later.
    const HANDOFF_SECONDS = 60;

    /**
     * Writes the part down and opens the builder on it, in a tab of its own so the station file
     * stays where it was. localStorage rather than sessionStorage: a tab opened with window.open
     * only inherits a COPY of session storage, and only when the browser treats it as an
     * auxiliary context - localStorage is shared across the origin's tabs either way.
     */
    function openBuilder(handoff) {
        try {
            localStorage.setItem(HANDOFF_KEY, JSON.stringify({ ...handoff, at: Date.now() }));
        } catch (error) {
            console.error('[TransPoster]', 'לא הצלחתי להעביר את הנתונים לבנאי', error);

            return;
        }

        window.open(BUILDER_PAGE[handoff.part], '_blank');
    }

    function editButton(handoff) {
        const button = tpEditButton(TEXT.edit, TEXT.editTitle);
        button.addEventListener('click', () => openBuilder(handoff()));

        return button;
    }

    /**
     * The language panels a part is produced with, given the Hebrew one and the secondary one
     * or null. A part whose secondary language has no text of its own prints Hebrew alone:
     * putting the Hebrew text on the second panel makes the producer set it in the secondary
     * language's direction, which turns the Hebrew round, and an empty panel prints a blank
     * half. One panel is what the builder itself produces in single-language mode.
     */
    const panelsFor = (hebrew, secondary) => (secondary === null ? [hebrew] : [hebrew, secondary]);

    // ------------------------------------------------------------------ the tab

    function mount() {
        const routesTab = document.getElementById('routes-tab');
        const routesPane = document.getElementById('routes');

        if (!routesTab || !routesPane || document.getElementById(TAB_ID)) {
            return;
        }

        tpInjectStyle(STYLE_ID, CSS);

        const button = tpCreate('button', 'nav-link', TEXT.tabTitle);
        button.id = TAB_ID;
        button.type = 'button';
        button.setAttribute('role', 'tab');
        button.dataset.bsToggle = 'tab';
        button.dataset.bsTarget = `#${PANE_ID}`;

        const item = tpCreate('li', 'nav-item');
        item.setAttribute('role', 'presentation');
        item.appendChild(button);
        routesTab.closest('ul.nav-tabs').appendChild(item);

        const pane = tpCreate('div', 'tab-pane fade');
        pane.id = PANE_ID;
        pane.setAttribute('role', 'tabpanel');
        pane.setAttribute('aria-labelledby', TAB_ID);
        routesPane.parentElement.appendChild(pane);

        // The routes are fetched when the tab is first opened rather than on every page load:
        // the stop page is opened far more often than this tab is
        button.addEventListener('shown.bs.tab', () => load(pane), { once: true });
    }

    function load(pane) {
        // The signage tab lists the actual sub-stop IDs, including custom platforms.
        // A single stop has no platform tabs and uses the ID from the details page.
        const tabs = document.querySelector('#signage #myTab');
        const content = tpCreate('div');

        function selectFlag(id) {
            // A slow response for the previous selection can only update its detached panel.
            const panel = tpCreate('div');
            content.replaceChildren(panel);
            showFlag(panel, id, Boolean(tabs));
        }

        if (tabs) {
            const platforms = [...tabs.querySelectorAll('button[id]')].map(button => ({
                id: /^tab-(\d+)-btn$/.exec(button.id)?.[1],
                name: extractPlatform(button.textContent),
            })).filter(platform => platform.id)
                .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'he', { numeric: true }));

            if (!platforms.length) {
                pane.appendChild(alertBox('secondary', TEXT.noFlags));
                return;
            }
            pane.appendChild(platformBar(platforms, selectFlag));
            pane.appendChild(content);
            selectFlag(platforms[0].id);
        } else {
            pane.appendChild(content);
            selectFlag(location.pathname.split('/').filter(Boolean).pop());
        }
    }

    async function showFlag(panel, id, isPlatform) {
        panel.textContent = TEXT.loading;

        try {
            const flag = await getJson(URLS.flag(id));
            if (!flag.routes.length) {
                panel.replaceChildren(alertBox('secondary', isPlatform ? TEXT.noRoutesForPlatform : TEXT.noRoutes));
                return;
            }

            const state = {
                stop: { code: String(flag.stopCode), name: flag.stopName.hebrew },
                platform: flag.platform,
                secondaryLang: flag.secondaryLanguage,
                secondaryName: flag.stopName.translation ?? '',
            };
            const problems = tpCreate('div');
            const scroll = tpCreate('div', 'tp505-scroll');
            const board = tpCreate('div', 'tp505-flag');
            scroll.appendChild(board);
            panel.replaceChildren(problems, scroll);

            appendHeadRow(board, state, problems);
            for (const strip of buildStrips(flag.routes)) {
                appendStripRow(board, state, strip, problems);
            }
        } catch (error) {
            panel.replaceChildren(alertBox('danger', `${TEXT.loadFailed}: ${error.message}`));
        }
    }

    function platformBar(platforms, selectFlag) {
        const bar = tpCreate('div', 'tp505-bar');
        const select = tpCreate('select', 'form-select form-select-sm w-auto');
        select.id = 'tp505-platform';

        for (const platform of platforms) {
            const option = tpCreate('option', null, `${TEXT.platformLabel} ${platform.name ?? platform.id}`);
            option.value = platform.id;
            select.appendChild(option);
        }

        select.addEventListener('change', () => selectFlag(select.value));

        const label = tpCreate('label', null, TEXT.platformLabel);
        label.htmlFor = select.id;
        bar.append(label, select);
        return bar;
    }

    // ------------------------------------------------------------------ rows

    function appendCell(flag, className, build) {
        const cell = tpCreate('div', `tp505-cell ${className}`);
        build?.(cell);
        flag.appendChild(cell);

        return cell;
    }

    /** An icon that goes quietly when its file is not there, leaving the label to speak. */
    function prependIcon(cell, src) {
        const image = tpCreate('img');
        image.src = src;
        image.alt = '';
        image.addEventListener('error', () => image.remove(), { once: true });

        cell.prepend(image);
    }

    /**
     * The symbol square: labelled at once and pictured when the picture can be had. The label
     * is what the reader needs, and waiting on a lookup to show it would hold the whole flag
     * back. A square whose icon file is missing, or whose lookup failed, reads as its label.
     *
     * A special symbol knows its own file; an operator's has to be looked up, because a line
     * names its operator without numbering it and the file is named by the number.
     */
    function appendSquareCell(flag, square) {
        return appendCell(flag, 'tp505-operator', cell => {
            if (square.icon) {
                cell.appendChild(tpCreate('span', 'tp505-operator-name', square.label));
                prependIcon(cell, square.icon);
            } else if (square.agency != null) {
                prependIcon(cell, URLS.operatorIcon(square.agency));
                const label = tpCreate('span', 'tp505-operator-name', String(square.agency));
                cell.appendChild(label);
                agencyNames().then(names => {
                    label.textContent = names.get(square.agency) ?? String(square.agency);
                });
            }
        });
    }

    function appendTextCell(flag, className, lang, dest, subDest) {
        return appendCell(flag, className, cell => {
            cell.lang = lang;
            cell.dir = lang === 'en' ? 'ltr' : 'rtl';

            // Marked rather than reworded: the cell still says what is missing, and the wash
            // is what catches the eye when scanning a flag for the gaps
            cell.classList.toggle('tp505-untranslated', !dest);

            cell.appendChild(dest
                ? tpCreate('span', 'tp505-dest', dest)
                : tpCreate('span', 'tp505-missing', TEXT.missingTranslation));

            if (subDest) {
                cell.appendChild(tpCreate('span', 'tp505-subdest', subDest));
            }
        });
    }

    /** What the head will print under the name: "תחנה 12345", and the platform when there is one. */
    function headSubtitle(lang, stop, platform) {
        const words = TpFlagKeywords[lang];

        const parts = [stop.code ? `${words.stop} ${String(stop.code).padStart(5, '0')}` : ''];

        if (platform) {
            parts.push(`${words.platform} ${platform}`);
        }

        return parts.filter(Boolean).join(' · ');
    }

    function appendHeadRow(flag, state, problems) {
        const { stop, secondaryLang } = state;

        // The head is printed for the selected platform; the whole station prints no platform
        const platform = state.platform ?? '';

        // The head carries no symbol square of its own; the cell holds the column open
        appendCell(flag, 'tp505-operator tp505-head');

        appendCell(flag, 'tp505-num tp505-icon tp505-head', cell => {
            const image = tpCreate('img');
            image.src = URLS.busIcon;
            image.alt = '';

            // An icon that cannot be had leaves the cell empty rather than broken
            image.addEventListener('error', () => {
                image.remove();
                cell.classList.remove('tp505-icon');
            }, { once: true });

            cell.appendChild(image);
        });

        appendTextCell(flag, 'tp505-head', 'he', stop.name, headSubtitle('he', stop, platform));

        appendTextCell(flag, 'tp505-head', secondaryLang, state.secondaryName,
            headSubtitle(secondaryLang, stop, platform));

        appendCell(flag, 'tp505-act tp505-head', cell => {
            const button = tpProduceButton(TEXT.produceHead);
            button.disabled = !stop.code;

            button.addEventListener('click', () => run(button, problems, () => {
                const panel = (lang, stopName) => ({ lang, stopName, stopCode: stop.code, platform });

                const sides = panelsFor(
                    panel('he', stop.name),
                    state.secondaryName ? panel(secondaryLang, state.secondaryName) : null);

                return tpProduceHead(sides, `ראש-תחנה-${stop.code}.pdf`);
            }));

            cell.append(button, editButton(() => ({
                part: 'header',
                secondaryLang: state.secondaryName ? secondaryLang : null,
                stopName: { he: stop.name, secondary: state.secondaryName },
                stopCode: stop.code ?? '',
                platform,
            })));
        });
    }

    function appendStripRow(flag, state, strip, problems) {
        const { secondaryLang } = state;

        appendSquareCell(flag, strip.square);

        appendCell(flag, 'tp505-num', cell => {
            for (const routeNum of strip.routes) {
                cell.appendChild(tpCreate('span', null, routeNum));
            }
        });

        appendTextCell(flag, 'tp505-text', 'he', strip.hebrew.dest, strip.hebrew.subDest);
        appendTextCell(flag, 'tp505-text', secondaryLang, strip.secondary.dest, strip.secondary.subDest);

        appendCell(flag, 'tp505-act', cell => {
            const button = tpProduceButton(TEXT.produceRow);

            const note = tpCreate('div', 'tp505-note');

            button.addEventListener('click', () => run(button, problems, async () => {
                const panel = (lang, text) => ({
                    lang,
                    destType: 'reg',
                    dest: text.dest ?? '',
                    subDest: text.subDest ?? '',
                    routes: strip.routes,
                });

                // The destination is what decides, not the sub-destination: the captions carry
                // their own translations, so a seasonal line with an untranslated destination
                // would otherwise print a second panel saying "Seasonal" over nothing.
                const sides = panelsFor(
                    panel('he', strip.hebrew),
                    strip.secondary.dest ? panel(secondaryLang, strip.secondary) : null);

                try {
                    const rowSpan = await tpProduceStrip(
                        sides,
                        `שורה-${state.stop.code ?? ''}-${strip.routes.join('-')}.pdf`,
                        span => (note.textContent = TEXT.trying(span)));

                    note.textContent = TEXT.rowSpan(rowSpan);
                } catch (error) {
                    // The note is left mid-sentence on the height that failed last; the alert
                    // the caller raises is what says what happened
                    note.textContent = '';

                    throw error;
                }
            }));

            cell.append(button, editButton(() => ({
                part: 'row',
                secondaryLang: strip.secondary.dest ? secondaryLang : null,
                destMode: strip.mode,
                dest: { he: strip.raw.hebrew.dest, secondary: strip.raw.secondary.dest },
                subDest: { he: strip.raw.hebrew.subDest, secondary: strip.raw.secondary.subDest },
                routes: strip.routes,
            })), note);
        });
    }

    /** One button, one job at a time, and whatever went wrong said out loud. */
    async function run(button, problems, job) {
        problems.textContent = '';

        try {
            await tpWhileBusy(button, TEXT.producing, job);
        } catch (error) {
            problems.appendChild(alertBox('danger', `${TEXT.produceFailed}: ${error.message}`));
        }
    }

    // ------------------------------------------------------------------ entry

    mount();
})();
