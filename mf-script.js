// mf-script.js

/**********************************************************
 * 
 *  Dynamically add the external stylesheet link to the <head>
 *  Nov 2024 - Mathias Nitzsche
 * 
 **********************************************************/
function addMachtfitCss() {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/metabase-custom/mf-style.css';
    document.head.appendChild(link);
}

/**********************************************************
 * 
 *  Save User ID into cookie, to allow accessing the value in nginx logs
 *  https://machtfit.atlassian.net/browse/DATA-1889
 *  Nov 2024 - Jonathan Fiebelkorn
 * 
 **********************************************************/
let userIdCookieDone = false;
async function setUserIdCookie() {
    // Embedded and public pages have no logged-in user, and the login page has none yet
    if (userIdCookieDone || /^\/(embed|public|auth)\//.test(window.location.pathname)) {
        return;
    }
    userIdCookieDone = true;
    try {
        // Ask the API: where the page keeps the user internally changes between Metabase versions
        const response = await fetch('/api/user/current');
        const user = response.ok ? await response.json() : null;
        if (!user || !Number.isInteger(user.id)) {
            userIdCookieDone = false; // not logged in yet, try again on the next URL change
            return;
        }
        const secondsUntilExpire = 365 * 24 * 60 * 60; // Cookie expires in 1 Year
        document.cookie = `mb_uid=${user.id};max-age=${secondsUntilExpire};path=/`;
    } catch (error) {
        userIdCookieDone = false;
        console.warn('mf-script: could not set mb_uid', error);
    }
}

/**********************************************************
 * 
 *  Display the red notice based on the URL
 *  https://machtfit.atlassian.net/browse/DATA-1902
 *  Nov 2024 - Mathias Nitzsche, Jonathan Fiebelkorn
 * 
 **********************************************************/
function checkAndDisplayNotice() {
    // Check if the URL matches the pattern
    const regex = /\/question#/;

    if (regex.test(window.location.href)) {
        // Insert the notice within the header
        const targetElement = document.querySelector("header > div > div");
        if (!targetElement) {
            setTimeout(checkAndDisplayNotice, 500); // the header is not drawn yet
            return;
        }
        if (!document.querySelector('.mf-notice')) {
            // Create the notice div and set HTML content directly
            const noticeElement = document.createElement('div');
            noticeElement.className = 'mf-notice';
            // <h1 class="mf-headline">WARNING!</h1>
            noticeElement.innerHTML = `
                <p class="mf-message">This view is <i>unsaved</i> and <i>unmaintained</i>. If you need the data in the future please read <a href="https://machtfit.atlassian.net/wiki/spaces/DATA/pages/4687921298/Unsaved+Questions" target="_blank" title="Open Confluence">THIS</a>!</p>
            `;

            targetElement.insertAdjacentElement('afterend', noticeElement);
        }
    } else {
        // If the URL doesn't match, remove the notice if it's present
        const notice = document.querySelector('.mf-notice');
        if (notice) {
            notice.remove();
        }
    }
}

/**********************************************************
 * 
 *  Run code on SPA url change
 *  https://machtfit.atlassian.net/browse/DATA-1902
 *  Nov 2024 - Mathias Nitzsche, Jonathan Fiebelkorn
 * 
 **********************************************************/
function registerUrlChangeListener(listener) {
    const urlChangeListenerFunction = () => runStep(listener);

    // Add event listeners for URL changes (SPA behavior)
    window.addEventListener('popstate', urlChangeListenerFunction);

    // Override pushState and replaceState to capture changes in SPA routing
    const originalPushState = history.pushState;
    history.pushState = function(state, title, url) {
        originalPushState.apply(this, arguments);
        urlChangeListenerFunction();
    };

    const originalReplaceState = history.replaceState;
    history.replaceState = function(state, title, url) {
        originalReplaceState.apply(this, arguments);
        urlChangeListenerFunction();
    };
}

/**********************************************************
 * 
 *  Filter PopUp Hover 
 * 
 **********************************************************/
function registerFilterHoverHack() {
    document.addEventListener('mouseover', (event) => {
        const popup = document.querySelector('.popover');  // Get the popup element
        const targetElement = document.querySelector("#Dashboard-Parameters-And-Cards-Container [data-testid='fixed-width-filters']");
        if (targetElement) {
            const isPopoverHovered = popup && (event.target === popup || popup.contains(event.target));
            targetElement.classList.toggle('hovered', isPopoverHovered);
        }
    });
}


/**********************************************************
 * 
 *  Allow Markdown Links everywhere (especially field descriptions)
 * 
 **********************************************************/
function registerMarkdownLinkConverter() {
    function convertMarkdownLinks(root = document) {
        const regex = /\[([a-zA-Z0-9äöüÄÖÜßéèê \-']+)\]\((https?:\/\/[^\s)]+)\)/g;

        function linkify(node) {
            const text = node.nodeValue;
            const matches = [...text.matchAll(regex)];
            const parent = node.parentElement;

            // Never touch text that somebody is editing, or that already is a link
            if (matches.length === 0 || !parent || parent.isContentEditable
                || parent.closest('a, textarea, script, style, .cm-editor, div[data-testid="native-query-editor-container"]')
            ) {
                return;
            }

            const fragment = document.createDocumentFragment();
            let position = 0;
            matches.forEach((match) => {
                fragment.append(text.slice(position, match.index));
                const link = document.createElement('a');
                link.href = match[2];
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.className = 'customer_markdown_links';
                link.textContent = match[1];
                fragment.append(link);
                position = match.index + match[0].length;
            });
            fragment.append(text.slice(position));

            // Keep the emptied text node: Metabase still holds a reference to it and may remove it later
            parent.insertBefore(fragment, node);
            node.nodeValue = '';
        }

        function processNode(node) {
            if (node.nodeType === Node.TEXT_NODE) {
                linkify(node);
            } else if (node.nodeType === Node.ELEMENT_NODE && node.tagName !== "TEXTAREA" && node.tagName !== "INPUT") {
                [...node.childNodes].forEach(processNode);
            }
        }

        processNode(root);
    }

    // MutationObserver to detect dynamically added content
    function observeMarkdownLinks() {
        const observer = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                mutation.addedNodes.forEach((node) => {
                    if (node.nodeType === Node.ELEMENT_NODE) {
                        convertMarkdownLinks(node);
                    }
                });
            });
        });

        observer.observe(document.body, { childList: true, subtree: true });
    }

    // Run on page load
    convertMarkdownLinks(document.body);

    // Observe dynamically added content
    observeMarkdownLinks();

    // Re-run on URL change
    registerUrlChangeListener(() => {
        convertMarkdownLinks(document.body);
    });
}




/**********************************************************
 * 
 *  Execute on page load
 * 
 **********************************************************/
// One failing step must not stop the others
function runStep(step) {
    try {
        step();
    } catch (error) {
        console.warn('mf-script: step failed', error);
    }
}

function initOnPageLoad() {
    [
        addMachtfitCss,
        setUserIdCookie,
        checkAndDisplayNotice,
        registerFilterHoverHack,
        () => registerUrlChangeListener(() => {
            setUserIdCookie();
            checkAndDisplayNotice();
        }),
        registerMarkdownLinkConverter,
    ].forEach(runStep);
}

// Check the URL when the page loads
window.addEventListener("load", initOnPageLoad);
