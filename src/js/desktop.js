// Windows XP desktop: shown 3 seconds after the boot screen.
// Native JS, no framework and no build step.
(() => {
    "use strict";

    const BOOT_DELAY = 1500;
    const FADE_DURATION = 700;
    const STARTUP_SOUND = "../ressources/sounds/startup.mp3"; // relative to index.html
    const STARTUP_VOLUME = 0.3;

    // ---------- Data ----------
    const asset = (name) =>
        `https://cdn.jsdelivr.net/gh/olja-milovic/windows-xp-assets@main/assets/${name}.webp`;

    const IMAGES = {
        Avatar: asset("avatar"),
        All_Programs: asset("all_programs"),
        Log_Off: asset("log_off"),
        Turn_Off: asset("turn_off"),
        // Drawn here: the asset pack has no second "session" icon
        Sign_Out: "data:image/svg+xml," + encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="1" y="1" width="22" height="22" rx="4" fill="#d9461f" stroke="#fff" stroke-width="1.5"/><path d="M10 6H6v12h4M10 12h9M15.5 8.5 19 12l-3.5 3.5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
        ),
    };

    const GUEST_NAME = "Inconnu";

    // Menu entries. `icon: null` draws a placeholder box:
    // put the image URL (or an asset(...) call) in `icon` when you have it.
    const appIcon = (file) => `../ressources/app%20icons/${file}`;
    const LEFT_APPS = [
        {
            icon: appIcon("maiacard.ico"),
            name: "Maia-card Game",
            children: [
                { icon: appIcon("maiacard.ico"), name: "Paquet du jour" },
                { icon: appIcon("collection.ico"), name: "Collection" },
            ],
        },
        {
            icon: appIcon("Maiakart.png"),
            name: "Maiakart",
            children: [
                { icon: appIcon("Maiakart.png"), name: "Course Maiakart" },
                { icon: appIcon("classement.ico"), name: "Classement Maiakart" },
            ],
        },
        {
            icon: "../ressources/stickers/maiaclown.png",
            name: "Maia-squive",
            children: [
                { icon: "../ressources/stickers/maiaclown.png", name: "Jeu Maia-squive" },
                { icon: appIcon("classement.ico"), name: "Classement Maia-squive" },
            ],
        },
        { icon: appIcon("shop.ico"), name: "Boutique" },
        { icon: appIcon("star.png"), name: "Achievements" },
    ];
    // Entries for signed-in players only (the others are open to everyone)
    const MEMBERS_ONLY = ["Paquet du jour", "Course Maiakart", "Jeu Maia-squive", "Boutique", "Achievements"];
    const RIGHT_APPS = [
        {
            icon: appIcon("gif.ico"),
            name: "Gif",
            // Entries with `children` get a dropdown menu
            children: [
                { icon: appIcon("gifmaker.ico"), name: "Gif Maker" },
                { icon: appIcon("gifeffect.ico"), name: "Gif Effect" },
                { icon: appIcon("bank.ico"), name: "Banque de gif" },
            ],
        },
    ];
    const LOGIN_BUTTON = { icon: IMAGES.Log_Off, name: "Se connecter", action: "login" };
    const LOGOUT_BUTTON = { icon: IMAGES.Sign_Out, name: "Déconnexion", action: "logout" };
    const FOOTER_BUTTONS = [
        LOGIN_BUTTON, // swapped with LOGOUT_BUTTON once signed in
        { icon: IMAGES.Turn_Off, name: "Éteindre l'ordinateur", action: "shutdown" },
    ];

    // ---------- DOM helpers ----------
    // h("div", { class: "x", onclick: fn }, child, [children], "text")
    const h = (tag, props = {}, ...children) => {
        const node = document.createElement(tag);
        for (const [key, value] of Object.entries(props)) {
            if (value == null || value === false) continue;
            if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
            else node.setAttribute(key, value === true ? "" : value);
        }
        node.append(...children.flat().filter((c) => c != null && c !== false));
        return node;
    };

    const img = (src, alt, height, width = height, className = "") =>
        src
            ? h("img", { src, alt, width, height, class: className, draggable: "false" })
            : h("span", {
                  class: "xp-icon-placeholder",
                  style: `width:${width}px;height:${height}px`,
                  "aria-hidden": "true",
              });

    // ---------- Components ----------
    const shine = (modifier) => h("div", { class: `xp-shine ${modifier}` });

    // Entries that open an app window (not the ones with a dropdown), by name
    const appsByName = new Map();

    const menuButton = (app, { size, nameClass = "" } = {}) => {
        if (!app.submenu) appsByName.set(app.name, app);
        return h(
            "button",
            {
                class: `xp-btn ${app.className || ""}`.trim(),
                type: "button",
                "data-app": app.submenu ? null : app.name,
            },
            img(app.icon, "", size),
            h(
                "div",
                { class: "xp-btn__text" },
                h(
                    "div",
                    { class: nameClass },
                    app.name,
                    app.submenu && h("span", { class: "xp-caret", "aria-hidden": "true" })
                ),
                app.description && h("div", { class: "xp-btn__desc" }, app.description)
            )
        );
    };

    // Entry with a dropdown. Mobile first: the list opens inline under the
    // entry; on wide screens CSS turns it into a flyout beside the menu.
    const setSubOpen = (sub, open) => {
        sub.classList.toggle("is-open", open);
        sub.firstElementChild.setAttribute("aria-expanded", String(open));
    };

    const subMenu = (app, { size, childSize = size }) => {
        const button = menuButton(
            { ...app, submenu: true },
            { size, nameClass: "is-bold xp-btn__name--split" }
        );
        button.setAttribute("aria-haspopup", "true");
        button.setAttribute("aria-expanded", "false");

        const sub = h(
            "div",
            { class: "xp-sub" },
            button,
            h(
                "div",
                { class: "xp-sub__list" },
                app.children.map((child) => menuButton(child, { size: childSize }))
            )
        );
        button.addEventListener("click", () => setSubOpen(sub, !sub.classList.contains("is-open")));
        return sub;
    };

    const footerButton = ({ icon, name, action }) =>
        h(
            "button",
            { class: "xp-footer-btn", type: "button", "data-action": action },
            h("div", { class: "xp-footer-btn__inner" }, img(icon, "", 26), name)
        );

    const startMenu = () =>
        h(
            "div",
            { class: "xp-menu" },
            // Header
            h(
                "div",
                { class: "xp-menu__header" },
                shine("xp-shine--header"),
                h("div", { class: "xp-avatar" }, img(IMAGES.Avatar, "Avatar", 48)),
                h("div", { class: "xp-username" }, GUEST_NAME)
            ),
            // Body
            h(
                "div",
                { class: "xp-menu__body" },
                h("div", { class: "xp-menu__line xp-menu__line--1" }),
                h("div", { class: "xp-menu__line xp-menu__line--2" }),
                h(
                    "div",
                    { class: "xp-section xp-section--left" },
                    LEFT_APPS.map((app) =>
                        app.children
                            ? subMenu(app, { size: 38, childSize: 30 })
                            : menuButton(app, { size: 38, nameClass: "is-bold" })
                    ),
                    h(
                        "div",
                        { class: "xp-section__bottom" },
                        h("hr"),
                        h(
                            "div",
                            { class: "xp-settings-row" },
                            h("button", { class: "xp-btn xp-btn--center", type: "button", "data-action": "settings" }, "Paramètres")
                        ),
                        h(
                            "button",
                            { class: "xp-btn xp-btn--center xp-all-programs-btn", type: "button", "aria-expanded": "false" },
                            "Tous les programmes",
                            img(IMAGES.All_Programs, "", 30, "auto", "xp-all-programs")
                        )
                    )
                ),
                h(
                    "div",
                    { class: "xp-section xp-section--right" },
                    RIGHT_APPS.map((app) =>
                        app.children
                            ? subMenu(app, { size: 30 })
                            : menuButton(app, { size: 30, nameClass: "is-bold" })
                    ),
                    // "Raid du mois" (raid.js fills the block), then the ranking, always there
                    h("div", { class: "xp-raid-host" }),
                    h("hr"),
                    menuButton({ icon: appIcon("classement.ico"), name: "Classement Raid" }, { size: 30, nameClass: "is-bold" })
                )
            ),
            // Footer
            h(
                "div",
                { class: "xp-menu__footer" },
                FOOTER_BUTTONS.map(footerButton)
            )
        );

    // Classic XP dialog. Native <dialog>: Escape, focus trap and backdrop for free.
    // On OK it fires `xp:login` on document with { username, password }:
    // listen to it later to call Supabase.
    const loginDialog = () => {
        const username = h("input", {
            id: "xp-login-user",
            name: "username",
            type: "text",
            autocomplete: "username",
            autocapitalize: "off",
            spellcheck: "false",
            autofocus: true,
        });
        const password = h("input", {
            id: "xp-login-pass",
            name: "password",
            type: "password",
            autocomplete: "current-password",
        });

        const dialog = h("dialog", { class: "xp-dialog", "aria-labelledby": "xp-login-title" });
        const close = () => dialog.close();

        const form = h(
            "form",
            { class: "xp-dialog__form" },
            h(
                "div",
                { class: "xp-dialog__field" },
                h("label", { for: "xp-login-user" }, "Nom d'utilisateur :"),
                username
            ),
            h(
                "div",
                { class: "xp-dialog__field" },
                h("label", { for: "xp-login-pass" }, "Mot de passe :"),
                password
            ),
            h(
                "div",
                { class: "xp-dialog__buttons" },
                h("button", { class: "xp-win-btn xp-win-btn--default", type: "submit" }, "OK"),
                h("button", { class: "xp-win-btn", type: "button", onclick: close }, "Annuler")
            )
        );

        form.addEventListener("submit", (event) => {
            event.preventDefault();
            document.dispatchEvent(
                new CustomEvent("xp:login", {
                    detail: { username: username.value, password: password.value },
                })
            );
            close();
        });
        dialog.addEventListener("close", () => form.reset());

        dialog.append(titleBar("xp-login-title", "Ouvrir une session", close), form);
        return dialog;
    };

    // Blue title bar with the red close cross, shared by the XP dialogs
    function titleBar(id, text, onClose, { flag = true } = {}) {
        return h(
            "div",
            { class: "xp-dialog__title" },
            h(
                "span",
                { class: "xp-dialog__title-text", id },
                flag && h("span", { class: "xp-start__flag", "aria-hidden": "true" }),
                text
            ),
            h("button", {
                class: "xp-dialog__close",
                type: "button",
                "aria-label": "Fermer",
                onclick: onClose,
            })
        );
    }

    // Warning popup shown on top of the login dialog (opened right after it)
    const noticeDialog = () => {
        const dialog = h("dialog", {
            class: "xp-dialog xp-dialog--notice",
            role: "alertdialog",
            "aria-labelledby": "xp-notice-title",
            "aria-describedby": "xp-notice-text",
        });
        const close = () => dialog.close();

        dialog.append(
            titleBar("xp-notice-title", "Beyzone", close),
            h(
                "div",
                { class: "xp-dialog__form" },
                h(
                    "div",
                    { class: "xp-notice" },
                    h("span", { class: "xp-notice__icon", "aria-hidden": "true" }),
                    h(
                        "p",
                        { id: "xp-notice-text" },
                        "Si vous n'avez pas déjà de compte, contacter l'administrateur par mp sur discord: revo."
                    )
                ),
                h(
                    "div",
                    { class: "xp-dialog__buttons xp-dialog__buttons--center" },
                    h(
                        "button",
                        {
                            class: "xp-win-btn xp-win-btn--default",
                            type: "button",
                            autofocus: true,
                            onclick: close,
                        },
                        "OK"
                    )
                )
            )
        );
        return dialog;
    };

    // Window for an app, filling the screen above the taskbar: its icon replaces
    // the flag in the title bar. There is only one window: opening another app
    // drops the content of the current one, so a single app lives at a time.
    // Non-modal (show, not showModal) so the taskbar stays usable.
    // Apps register themselves in window.BEYZONE_APPS[name] = mount(container);
    // mount returns a function that stops the app (timers, loops…).
    // The other windows are blank for now.
    const appDialog = () => {
        const dialog = h("dialog", { class: "xp-app", "aria-labelledby": "xp-app-title" });
        const iconSlot = h("span", { class: "xp-app__icon" });
        const title = h("span", { id: "xp-app-title" });
        const body = h("div", { class: "xp-app__body" });
        let current = null;
        let unmount = null;
        const clear = () => {
            unmount?.();
            unmount = null;
            body.replaceChildren();
        };
        const close = () => {
            dialog.close();
            clear();
            current = null;
        };
        // Non-modal dialogs don't close on Escape by themselves
        dialog.addEventListener("keydown", (event) => {
            if (event.key === "Escape") close();
        });

        dialog.append(
            h(
                "div",
                { class: "xp-dialog__title" },
                h("span", { class: "xp-dialog__title-text" }, iconSlot, title),
                h("button", {
                    class: "xp-dialog__close",
                    type: "button",
                    "aria-label": "Fermer",
                    onclick: close,
                })
            ),
            body
        );

        const open = (app) => {
            if (window.BeyzoneRaid?.inBattle()) return; // (the fight of the Raid: no other window)
            dialog.show();
            if (current !== app.name) {
                current = app.name;
                clear();
                iconSlot.replaceChildren(img(app.icon, "", 20));
                title.textContent = app.name;
                unmount = window.BEYZONE_APPS?.[app.name]?.(body) ?? null;
            }
        };
        // closes the window if it shows one of these apps
        const closeApps = (names) => {
            if (names.includes(current)) close();
        };
        return { dialog, open, closeApps, close };
    };

    // ---------- App ----------
    function mountDesktop(root) {
        let menuOpen = true;

        const menu = startMenu();

        // Drawn in CSS (flag = SVG background), so it stays sharp at any pixel density.
        // Hover is pure CSS; "pressed" is the .is-open class.
        const startButton = h(
            "button",
            { class: "xp-start", type: "button" },
            h("span", { class: "xp-start__flag", "aria-hidden": "true" }),
            h("span", { class: "xp-start__label" }, "démarrer")
        );

        const clock = h("div", { class: "xp-clock" });

        // Signature next to the clock: click for the show (see party.js)
        const credit = h("button", { class: "xp-credit", type: "button" }, "par revo.");
        for (const type of ["pointerenter", "touchstart", "focus"]) {
            credit.addEventListener(type, () => document.dispatchEvent(new CustomEvent("xp:party-intent")), { passive: true });
        }
        credit.addEventListener("click", () => {
            const box = credit.getBoundingClientRect();
            document.dispatchEvent(
                new CustomEvent("xp:party", { detail: { x: box.left + box.width / 2, y: box.top } })
            );
        });

        const taskbar = h(
            "div",
            { class: "xp-taskbar" },
            shine("xp-shine--taskbar"),
            startButton,
            h("div", { class: "xp-taskbar__spacer" }),
            h("div", { class: "xp-tray" }, credit, clock)
        );

        const appWindow = appDialog();
        const desktop = h("div", { class: "xp-desktop" }, appWindow.dialog, menu, taskbar);

        const settingsRow = menu.querySelector(".xp-settings-row");
        const allPrograms = menu.querySelector(".xp-all-programs-btn");
        const setSettingsOpen = (open) => {
            settingsRow.classList.toggle("is-open", open);
            allPrograms.setAttribute("aria-expanded", String(open));
        };
        allPrograms.addEventListener("click", () => setSettingsOpen(!settingsRow.classList.contains("is-open")));
        settingsRow.querySelector("button").addEventListener("click", () => {
            if (window.BeyzoneRaid?.inBattle()) return;
            setMenuOpen(false);
            window.BeyzoneSettings?.open();
        });

        const setMenuOpen = (open) => {
            menuOpen = open;
            if (!open) setSettingsOpen(false);
            menu.classList.toggle("is-closed", !open);
            if (open) document.dispatchEvent(new CustomEvent("xp:menu-open")); // (raid.js: the block is brought up to date)
            if (!open) menu.querySelectorAll(".xp-sub.is-open").forEach((sub) => setSubOpen(sub, false));
            startButton.classList.toggle("is-open", open);
            startButton.setAttribute("aria-expanded", String(open));
        };

        startButton.addEventListener("click", () => {
            setMenuOpen(!menuOpen);
            document.dispatchEvent(new CustomEvent("xp:ach", { detail: { key: "depart" } })); // (achievements.js)
        });

        // Click on the empty desktop, in the app window or on the taskbar
        // (but not Start) closes the menu
        desktop.addEventListener("click", (event) => {
            const { target } = event;
            // A click outside a dropdown folds it back
            menu.querySelectorAll(".xp-sub.is-open").forEach((sub) => {
                if (!sub.contains(target)) setSubOpen(sub, false);
            });
            if (
                target === desktop ||
                appWindow.dialog.contains(target) ||
                (taskbar.contains(target) && !startButton.contains(target))
            ) {
                setMenuOpen(false);
            }
        });

        // Real clock, e.g. "10:56 PM"
        const timeFormat = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
        const tick = () => (clock.textContent = timeFormat.format(new Date()));
        tick();
        setInterval(tick, 15000);

        // Greyed out with a padlock until signed in. aria-disabled rather than
        // disabled: the entry still gets hover, focus and taps to show why
        const setLocked = (locked) => {
            for (const name of MEMBERS_ONLY) {
                const button = menu.querySelector(`[data-app="${name}"]`);
                button.setAttribute("aria-disabled", String(locked));
                if (locked) button.dataset.hint = "Connecte-toi pour y accéder";
                else delete button.dataset.hint;
                button.classList.remove("is-hinting");
            }
            if (locked) appWindow.closeApps(MEMBERS_ONLY);
        };
        setLocked(true);

        // The fight of the Raid (raid.js): the window opened is closed, the menu folds when it starts
        document.addEventListener("xp:raid-battle", ({ detail }) => {
            if (detail.on) appWindow.close();
        });
        document.addEventListener("xp:menu-close", () => setMenuOpen(false));

        // An app asks for another one (e.g. the Paquet du jour sends to the shop of the Mega packs)
        document.addEventListener("xp:open-app", ({ detail }) => {
            const app = appsByName.get(detail?.name);
            if (!app) return;
            setMenuOpen(false);
            appWindow.open(app);
        });

        // The icon worn from the shop (see shop.js) replaces the pawn of the Start menu
        document.addEventListener("xp:avatar", ({ detail }) => {
            const picture = menu.querySelector(".xp-avatar img");
            picture.src = detail.url || IMAGES.Avatar;
            picture.classList.toggle("is-card", Boolean(detail.url));
        });

        // Signed in or out (see auth.js): header name, session button and locks follow
        let player = null; // the signed-in player: a tap on the picture or the name opens his profile (profile.js)
        const header = menu.querySelector(".xp-menu__header");
        header.addEventListener("click", (event) => {
            if (!player || window.BeyzoneRaid?.inBattle() || !event.target.closest(".xp-avatar, .xp-username")) return;
            window.BeyzoneProfile?.open(player);
            setMenuOpen(false);
        });
        document.addEventListener("xp:session", ({ detail: { username } }) => {
            player = username || null;
            header.classList.toggle("is-player", Boolean(username));
            setLocked(!username);
            menu.querySelector(".xp-username").textContent = username || GUEST_NAME;
            menu.querySelector('[data-action="login"], [data-action="logout"]').replaceWith(
                footerButton(username ? LOGOUT_BUTTON : LOGIN_BUTTON)
            );
        });

        // "Se connecter" opens the login dialog
        const login = loginDialog();
        const notice = noticeDialog();
        let hintTimer = 0;
        menu.addEventListener("click", (event) => {
            // Locked entry: nothing opens, the message shows (touch has no hover)
            const locked = event.target.closest('[aria-disabled="true"]');
            if (locked) {
                clearTimeout(hintTimer);
                menu.querySelectorAll(".is-hinting").forEach((b) => b.classList.remove("is-hinting"));
                locked.classList.add("is-hinting");
                hintTimer = setTimeout(() => locked.classList.remove("is-hinting"), 2500);
                return;
            }
            // An app entry opens its window
            const app = appsByName.get(event.target.closest("[data-app]")?.dataset.app);
            if (app) {
                setMenuOpen(false);
                appWindow.open(app);
                return;
            }
            const action = event.target.closest("[data-action]")?.dataset.action;
            if (!action) return;
            setMenuOpen(false);
            if (action === "login") {
                login.showModal();
                // Opened second, so it sits on top of the login dialog
                notice.showModal();
            } else if (action === "logout") {
                document.dispatchEvent(new CustomEvent("xp:logout"));
            } else if (action === "shutdown") {
                // "Éteindre l'ordinateur" -> fake virus (see virus.js)
                document.dispatchEvent(new CustomEvent("xp:shutdown"));
            }
        });

        root.append(desktop, login, notice);
        setMenuOpen(true);
    }

    // ---------- Boot screen -> desktop ----------
    const root = document.getElementById("root");
    const boot = document.querySelector(".windows__bg");

    mountDesktop(root);

    // Start-up jingle (loads behind the boot screen). Browsers only allow sound
    // after a touch of the visitor: that is why the boot screen waits for one
    // before it fades, and the jingle starts inside that click.
    const startup = new Audio(STARTUP_SOUND);
    startup.preload = "auto";
    startup.volume = STARTUP_VOLUME;

    // The desktop is built (and its images preloaded) behind the boot screen
    // but can't be reached until the boot screen is gone.
    root.inert = true;
    if (!boot) {
        root.inert = false;
        return;
    }
    const hint = boot.querySelector(".windows__hint");
    const enter = (event) => {
        // a modifier or Tab / Escape alone is not "continue"
        if (event.type === "keydown" && (event.repeat || ["Shift", "Control", "Alt", "Meta", "Tab", "Escape"].includes(event.key))) {
            return;
        }
        removeEventListener("click", enter, true);
        removeEventListener("keydown", enter, true);
        startup.play().catch(() => {}); // still silent if the browser refuses
        root.inert = false;
        boot.classList.add("is-done");
        setTimeout(() => boot.remove(), FADE_DURATION);
    };
    setTimeout(() => {
        boot.classList.add("is-ready");
        addEventListener("click", enter, true);
        addEventListener("keydown", enter, true);
        hint?.focus({ preventScroll: true });
    }, BOOT_DELAY);
})();
