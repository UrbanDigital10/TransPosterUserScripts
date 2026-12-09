(() => {
    'use strict';

    const footer = document.querySelector('main > footer');
    if (!footer || footer.querySelector('#tp-userscript-version')) {
        return;
    }

    const item = document.createElement('p');
    item.id = 'tp-userscript-version';
    item.className = 'm-0 fw-medium fs-9';
    item.dir = 'ltr';
    item.textContent = `UserScript ${TP_VERSION}`;
    footer.appendChild(item);
})();
