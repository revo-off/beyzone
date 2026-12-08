// Supabase login: listens to `xp:login` and `xp:logout` (sent by desktop.js),
// answers with `xp:session` { username } (null when signed out)
// and writes the results in the browser console.
(() => {
    "use strict";

    // Players only type a username; Supabase Auth wants an e-mail shaped id
    const EMAIL_DOMAIN = "@beyzone.local";

    const { supabaseUrl, supabaseKey } = window.BEYZONE_CONFIG || {};
    let client = null;

    if (!window.supabase) {
        console.error("[Beyzone] La librairie Supabase n'a pas été chargée.");
    } else if (!supabaseUrl || !supabaseKey) {
        console.error("[Beyzone] Renseigne supabaseUrl et supabaseKey dans config.js.");
    } else {
        try {
            client = window.supabase.createClient(supabaseUrl.trim(), supabaseKey.trim());
            window.BEYZONE_DB = client; // shared with the pages (leaderboard.js)
        } catch (error) {
            console.error("[Beyzone] Configuration Supabase invalide :", error.message);
        }
    }

    const login = async ({ username, password }) => {
        if (!client) {
            console.error("[Beyzone] Connexion impossible : Supabase n'est pas configuré.");
            return;
        }
        const name = username.trim().toLowerCase();
        if (!name || !password) {
            console.warn("[Beyzone] Connexion refusée : nom d'utilisateur ou mot de passe vide.");
            return;
        }

        const { error } = await client.auth.signInWithPassword({
            email: name + EMAIL_DOMAIN,
            password,
        });
        if (error) {
            console.error("[Beyzone] Connexion échouée :", error.message);
            return;
        }
        console.log(`[Beyzone] Connexion réussie : ${name}`);
    };

    const logout = async () => {
        if (!client) return;
        // "local": the player stays signed in on their other devices
        const { error } = await client.auth.signOut({ scope: "local" });
        if (error) console.error("[Beyzone] Déconnexion échouée :", error.message);
        else console.log("[Beyzone] Déconnexion réussie");
    };

    // ---------- Session ----------
    let userId = null;

    const announce = (username) =>
        document.dispatchEvent(new CustomEvent("xp:session", { detail: { username } }));

    const showProfile = async (user) => {
        const profile = await client
            .from("profiles")
            .select("username, score, data")
            .eq("id", user.id)
            .single();
        if (userId !== user.id) return; // signed out in the meantime
        if (profile.error) {
            console.error("[Beyzone] Profil illisible :", profile.error.message);
        } else {
            console.log("[Beyzone] Profil :", profile.data);
        }
        announce(profile.data?.username || user.email.split("@")[0]);
    };

    // Fires on login, logout and on page load (the session is remembered)
    client?.auth.onAuthStateChange((_event, session) => {
        const user = session?.user;
        if ((user?.id ?? null) === userId) return;
        userId = user?.id ?? null;
        // setTimeout: Supabase calls must not be made from inside this callback
        if (user) setTimeout(() => showProfile(user), 0);
        else announce(null);
    });

    document.addEventListener("xp:login", (event) => login(event.detail));
    document.addEventListener("xp:logout", logout);
})();
