// Supabase login: listens to `xp:login` (sent by the dialog in desktop.js)
// and writes the result in the browser console.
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

        const { data, error } = await client.auth.signInWithPassword({
            email: name + EMAIL_DOMAIN,
            password,
        });
        if (error) {
            console.error("[Beyzone] Connexion échouée :", error.message);
            return;
        }
        console.log(`[Beyzone] Connexion réussie : ${name}`);

        // Also checks that the table and its access rules work
        const profile = await client
            .from("profiles")
            .select("username, score, data")
            .eq("id", data.user.id)
            .single();
        if (profile.error) {
            console.error("[Beyzone] Profil illisible :", profile.error.message);
        } else {
            console.log("[Beyzone] Profil :", profile.data);
        }
    };

    document.addEventListener("xp:login", (event) => login(event.detail));
})();
